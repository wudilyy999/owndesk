import {
  integrateRevision,
  resolution,
  assignedPath,
  projectScope,
  projectPath,
} from "./child-workspace"
import { trackedLabChild, labNotes } from "./lab-child-control"
import { pool } from "@/db"
import { appendEvent } from "@/lib/task-events"
import { randomUUID } from "node:crypto"
import { childTeam, createChildRunner, subagentTools, type ChildJob } from "./subagents"
import { redactSecrets } from "@/lib/redact-secrets"
import { openLabJournal } from "./journal"
import type { ContextCheckpoint } from "@/lib/agent/context"
import { readResult, readResultTool } from "@/lib/agent/read-result"
import { previewInput, type developmentPreview } from "./dev-preview"
import { gitText, patch } from "./repo"
import type { DevelopmentCheck } from "./store"
import { labContext } from "./context"
// The reformer: a model working on the candidate copy inside the lab container. Its model
// requests are made here, in the trusted worker, so no key ever enters the lab. It can only
// read, search and write files and run the checks; what it says about tests never counts.
import { tool, type ModelMessage } from "ai"
import { z } from "zod"
import type { Objective } from "@/db/schema"
import { getSetting } from "@/lib/config"
import { labExec, readLabFile, type LabContainer } from "@/lib/evolution/lab"
import { LabBudgetError, SEGMENT } from "@/lib/evolution/meter"
import { isProtectedPath } from "@/lib/evolution/policy"
import { createModel } from "@/lib/providers/registry"
import { parseModelSpec } from "@/lib/providers/catalog"

const OUTPUT_CHARS = 12000

export type ReformerResult = {
  summary: string
  turns: number
  finished: boolean
  end?: "steps" | "cost"
  checks?: DevelopmentCheck[]
}

const relative = z
  .string()
  .trim()
  .min(1)
  .max(300)
  .refine(
    (value) =>
      !value.startsWith("/") &&
      !value.split("/").some((part) => part === ".." || part === ".git") &&
      /^[A-Za-z0-9_\-./[\]()@+ ]+$/.test(value),
    "Use a path relative to the project root"
  )
const quote = (value: string) => `'${value.replace(/'/g, "'\\''")}'`
const clip = (text: string, limit = OUTPUT_CHARS) =>
  text.length > limit
    ? `${text.slice(0, limit / 2)}\n…(${text.length - limit} chars cut)…\n${text.slice(-limit / 2)}`
    : text

const tools = {
  ...subagentTools,
  integrate_agent: tool({
    description:
      "Review and integrate one completed editor revision. On conflict read both versions and resubmit with explicit resolutions. Specify affected unit tests or run all. The merged source is tested in the isolated lab.",
    inputSchema: z.object({
      id: z.uuid(),
      resolutions: z.array(resolution).max(8).default([]),
      tests: z
        .array(assignedPath.refine((p) => /^tests\/.+\.test\.ts$/.test(p)))
        .max(12)
        .default([]),
    }),
  }),
  read_result: readResultTool,
  list_files: tool({
    description: "List files under a directory of the project (not node_modules).",
    inputSchema: z.object({
      dir: relative.default("."),
      depth: z.number().int().min(1).max(6).default(2),
    }),
  }),
  read_file: tool({
    description: "Read a text file with line numbers. Use offset/limit for long files.",
    inputSchema: z.object({
      path: relative,
      offset: z.number().int().min(1).default(1),
      limit: z.number().int().min(1).max(800).default(400),
    }),
  }),
  search: tool({
    description:
      "Search application code and tests for a regular expression (grep -E). Specify dir to search another directory. Returns file:line:text.",
    inputSchema: z.object({
      pattern: z.string().min(1).max(200),
      dir: relative.default("."),
    }),
  }),
  write_file: tool({
    description: "Create or overwrite a text file with the full new content.",
    inputSchema: z.object({ path: relative, content: z.string().max(200000) }),
  }),
  edit_file: tool({
    description:
      "Replace one exact occurrence of old_text with new_text in a file. old_text must match exactly once.",
    inputSchema: z.object({
      path: relative,
      old_text: z.string().min(1).max(50000),
      new_text: z.string().max(50000),
    }),
  }),
  view_diff: tool({
    description:
      "Read the current changes including unsaved edits, compared to the round start or the last completed turn.",
    inputSchema: z.object({ base: z.enum(["round", "checkpoint"]).default("round") }),
  }),
  preview_web: tool({
    description:
      "Verify a web behavior against your current source and a synthetic signed-in owner. Provide a local path, optional ordered click/fill actions and expected visible/absent text. Worker and channels are offline. Preview diaries: 公园散步, 番茄炒蛋, 整理周报 on successive days newest first.",
    inputSchema: previewInput,
  }),
  run_check: tool({
    description:
      "Run a check in the lab (no network): typecheck (tsc), lint (eslint on given files), format (prettier --write on given files), or unit tests (node test runner on given test files).",
    inputSchema: z.object({
      kind: z.enum(["typecheck", "lint", "format", "test"]),
      files: z.array(relative).max(20).default([]),
      expectation: z.string().trim().min(1).max(300).optional(),
    }),
  }),
  finish: tool({
    description:
      "End this round when the change is complete and typecheck passes. Summarize in plain Chinese for the owner what changed and how to use it.",
    inputSchema: z.object({ summary: z.string().trim().min(1).max(2000) }),
  }),
}

type ToolInput<K extends keyof typeof tools> =
  (typeof tools)[K] extends import("ai").Tool<infer I> ? I : never

async function runTool(
  lab: LabContainer,
  name: string,
  input: Record<string, unknown>
): Promise<{ ok: boolean; output: string }> {
  switch (name) {
    case "list_files": {
      const { dir, depth } = (
        tools.list_files.inputSchema as unknown as z.ZodType<ToolInput<"list_files">>
      ).parse(input)
      const result = await labExec(
        lab,
        `find ${quote(dir)} -maxdepth ${depth} \\( -name node_modules -o -name .next -o -name .git \\) -prune -o -print | sort | head -400`
      )
      return { ok: result.code === 0, output: clip(result.output) }
    }
    case "read_file": {
      const { path, offset, limit } = (
        tools.read_file.inputSchema as unknown as z.ZodType<ToolInput<"read_file">>
      ).parse(input)
      const result = await labExec(
        lab,
        `test -f ${quote(path)} && awk -v s=${offset} -v e=${offset + limit - 1} 'NR>=s && NR<=e {printf "%d\\t%s\\n", NR, $0} END {print "(" NR " lines)"}' ${quote(path)}`
      )
      return { ok: result.code === 0, output: result.output || "No such file" }
    }
    case "search": {
      const { pattern, dir } = (
        tools.search.inputSchema as unknown as z.ZodType<ToolInput<"search">>
      ).parse(input)
      const result = await labExec(
        lab,
        `grep -rnIE --exclude-dir=node_modules --exclude-dir=.next -e ${quote(pattern)} ${dir === "." ? "app components lib worker tests" : quote(dir)} | head -200`
      )
      return { ok: true, output: clip(result.output || "No matches") }
    }
    case "write_file": {
      const { path, content } = (
        tools.write_file.inputSchema as unknown as z.ZodType<ToolInput<"write_file">>
      ).parse(input)
      if (isProtectedPath(path))
        return {
          ok: false,
          output: `${path} is protected in this stage; do not change it.`,
        }
      const result = await labExec(
        lab,
        `mkdir -p "$(dirname ${quote(path)})" && cat > ${quote(path)}`,
        { input: content }
      )
      return {
        ok: result.code === 0,
        output: result.code === 0 ? "written" : result.output,
      }
    }
    case "edit_file": {
      const { path, old_text, new_text } = (
        tools.edit_file.inputSchema as unknown as z.ZodType<ToolInput<"edit_file">>
      ).parse(input)
      if (isProtectedPath(path))
        return {
          ok: false,
          output: `${path} is protected in this stage; do not change it.`,
        }
      const raw = await readLabFile(lab, path)
      if (raw === null) return { ok: false, output: "No such file" }
      const count = raw.split(old_text).length - 1
      if (count !== 1)
        return {
          ok: false,
          output: `old_text matched ${count} times; it must match exactly once`,
        }
      const result = await labExec(lab, `cat > ${quote(path)}`, {
        input: raw.replace(old_text, () => new_text),
      })
      return {
        ok: result.code === 0,
        output: result.code === 0 ? "edited" : result.output,
      }
    }
    case "run_check": {
      const { kind, files } = (
        tools.run_check.inputSchema as unknown as z.ZodType<ToolInput<"run_check">>
      ).parse(input)
      const list = files.map(quote).join(" ")
      const command =
        kind === "typecheck"
          ? "npx tsc --noEmit -p ."
          : kind === "lint"
            ? `npx eslint ${list || "app components lib worker"}`
            : kind === "format"
              ? `npx prettier --write ${list || "--check app components lib worker"}`
              : `npx tsx --import ./tests/setup-env.mjs --test ${list || "tests/*.test.ts"}`
      const result = await labExec(
        lab,
        `${command} > /tmp/check.log 2>&1; code=$?; tail -c 12000 /tmp/check.log; exit $code`,
        { timeoutMs: 600000 }
      )
      return { ok: result.code === 0, output: clip(result.output || "(no output)") }
    }
  }
  return { ok: false, output: `Unknown tool ${name}` }
}

export function reformerSystem(rules: string) {
  return [
    "You are the reformer of the OwnDesk improvement lab. You change a copy of the OwnDesk source code (a Next.js 16 + React 19 + TypeScript app with a Node worker, Postgres via drizzle) so it does what the owner asked. You work in an isolated lab with no network.",
    "Rules for candidate changes:",
    "- You may change lib/workstation.ts, lib/desktop.ts and worker/artifacts.ts. Their candidate runs use a scoped workstation gate and the installed fixed desktop image.",
    "- You may change app/, components/, lib/ and worker/ and add NEW test files under tests/ (name them *.test.ts so `npm test` runs them). Never modify or delete existing tests.",
    "- Never change: lib/evolution/, scripts/, deploy/, Dockerfile, workstation/, db/ except new db/extensions manifests, package.json or package-lock.json (no new dependencies), auth, secrets, vault, spend/budget, network guard, Docker transport, workstation image and agent tool code. Changes there are rejected automatically.",
    '- For a new table or nullable column, add a NEW db/extensions/<name>.json manifest. Example: {"operations":[{"op":"addColumn","table":"tasks","column":{"name":"review_note","type":"text"}}]}. For createTable provide columns and optionally primaryKey. Never change existing manifests or official migrations.',
    "- Read before you edit; keep the change small and focused; match the existing code style; keep user-facing text in Simplified Chinese like the rest of the UI.",
    "- Find the requested feature in application code. Once you have its entry points, edit them before broad searches or baseline checks. Stay focused on the feature; investigate protected lab/evaluator code or synthetic fixtures only when a reported failure requires it.",
    "- Split independent edits with spawn_agent role=editor. Wait for and review the private change, integrate_agent with affected tests, and resolve conflicts using both versions. Failed checks require repairs before finish.",
    "- For independent code investigation or test design, optionally spawn_agent on selected source files; continue working and use wait_agent for findings before relying on them. The child reads a frozen revision. Recheck citations if you edited the file. Its report is advice, never acceptance evidence. Close unneeded children. Simple changes need no delegation.",
    "- Pick the lightest observable check: run a focused test for logic and give its expectation; use preview_web for visible behavior, then fix and recheck. A web preview cannot verify a backend task or delivery. Use view_diff to inspect your changes.",
    "- Add at least one unit test for new logic. Run typecheck before finishing and fix every error. Format the files you changed with run_check format.",
    "- Claims about tests count for nothing: an independent evaluator rebuilds and retests everything.",
    rules ? `Project development rules (AGENTS.md, excerpt):\n${rules}` : "",
  ]
    .filter(Boolean)
    .join("\n")
}

export async function verifyIntegrated(
  lab: LabContainer,
  revision: string,
  restore: (commit: string) => Promise<void>,
  files: string[]
) {
  await restore(revision)
  return runTool(lab, "run_check", { kind: "test", files })
}
export const reformerJournal = (taskId: string, parent: string) =>
  openLabJournal<{
    commit: string
    failures: number
    children?: ChildJob[]
    progress: string[]
    checks?: DevelopmentCheck[]
    finished?: ReformerResult
  }>(taskId, "reformer", parent)

export async function runReformer(input: {
  objective: Objective
  taskId: string
  spec: string
  lab: LabContainer
  brief: string
  rules: string
  parent: string
  journal: Awaited<ReturnType<typeof reformerJournal>>
  restore: (commit: string) => Promise<void>
  cancelled: () => Promise<boolean>
  preview: ReturnType<typeof developmentPreview>
  capture: (previous: string) => Promise<string>
  maxTurns?: number
  log?: (line: string) => void
}): Promise<ReformerResult> {
  const model = await createModel(input.spec)
  const provider = parseModelSpec(input.spec)?.provider
  const providerOptions =
    provider === "custom" || provider === "openrouter"
      ? {
          [provider]: {
            reasoningEffort: (await getSetting("chat.reasoningEffort")) ?? "low",
          },
        }
      : undefined
  const journal = input.journal
  let commit = journal.last?.state.commit ?? input.parent
  await input.restore(commit)
  if (journal.last?.state.finished) return journal.last.state.finished
  const resume: { checkpoint?: ContextCheckpoint } = {
    checkpoint: journal.last?.checkpoint,
  }
  const messages: ModelMessage[] = [
    { role: "user", content: input.brief },
    ...journal.messages,
  ]
  const progress: string[] = journal.last?.state.progress ?? []
  const checks: DevelopmentCheck[] = journal.last?.state.checks ?? []
  const notes = () =>
    progress.length
      ? `\nRecent tool outcomes; continue from these files:\n${progress.slice(-12).join("\n").slice(-1800)}`
      : ""
  let typecheckFailures = journal.last?.state.failures ?? 0
  // No round limit set: the loop ends when the reformer finishes or the owner's limits stop it
  const maxTurns = input.maxTurns ?? input.objective.budget.roundMaxSteps ?? Infinity
  const scopes = new Map<string, Awaited<ReturnType<typeof projectScope>>>()
  const scoped = async (paths: string[]) => {
    const key = JSON.stringify(paths)
    let value = scopes.get(key)
    if (!value) {
      value = await projectScope(input.parent, paths, Object.keys(tools))
      scopes.set(key, value)
    }
    return value
  }
  let activeScope = await scoped([])
  const rootTools = Object.fromEntries(
    Object.entries(tools).filter(([n]) => activeScope.tools.includes(n))
  )
  const request = labContext({
    taskId: input.taskId,
    resume,
    spec: input.spec,
    segment: SEGMENT.reformer,
    model,
    providerOptions,
    tools: rootTools,
    output: 16000,
    timeout: 300000,
    system: (remainingSteps) =>
      `${reformerSystem(input.rules)}\nScoped project guidance: ${JSON.stringify([...activeScope.rules, ...activeScope.skills]).slice(0, 10000)}\n${remainingSteps === null ? "" : `After this request, ${remainingSteps} model requests remain in this round, shared with the candidate's chat and independent acceptance review. `}Use the relevant files you have already found, implement the smallest complete change, run the checks and finish promptly so the reviewer can use the remaining allowance.`,
  })
  const dirtyScopes = new Set<string>()
  const jobs = journal.last?.state.children ?? []
  const runChild = createChildRunner({
    onAttempt: async (job, id) => {
      const {
        rows: [r],
      } = await pool.query(
        "SELECT model,cost_micros::text AS cost FROM task_model_attempts WHERE task_id=$1 AND id=$2",
        [input.taskId, id]
      )
      await appendEvent(input.taskId, "child-charge:" + id, "child_charge", {
        id: job.id,
        model: r.model,
        costMicros: r.cost,
        attempt: id,
      })
    },
    guidance: (id, seq) => labNotes(input.taskId, id, seq),
    ...input,
    model,
    providerOptions,
    trace: async (job, entry) => {
      await appendEvent(input.taskId, "project:" + randomUUID(), "project_access", {
        childId: job.id,
        ...entry,
        message: `${job.role} · ${entry.tool ?? "项目权限"} · ${entry.path ?? job.files.join(", ")}`,
      })
    },
  })
  await using team = childTeam(
    input.taskId,
    jobs,
    (job, signal) =>
      trackedLabChild(input.taskId, input.spec, job, signal, (s) => runChild(job, s)),
    input.log
  )
  for (let turn = journal.turn; turn <= maxTurns; turn++) {
    if (await input.cancelled())
      return { summary: "本轮已停止", turns: turn - 1, finished: false, checks }
    await journal.begin()
    const from = messages.length
    let dirty = false
    const previous = commit
    const checkpoint = async () => {
      if (dirty) {
        commit = await input.capture(commit)
        dirty = false
      }
      return commit
    }
    const save = async (finished?: ReformerResult) => {
      await checkpoint()
      await journal.seal({
        messages: messages.slice(from),
        checkpoint: resume.checkpoint,
        state: {
          commit,
          failures: typecheckFailures,
          children: jobs,
          progress: progress.slice(-12),
          checks,
          finished,
        },
      })
    }
    let result
    try {
      result = await request(messages)
    } catch (error) {
      if (!(error instanceof LabBudgetError)) throw error
      const stopped: ReformerResult = {
        summary: error.message + notes(),
        turns: turn - 1,
        checks,
        finished: false,
        end: error.end,
      }
      await save(stopped)
      return stopped
    }
    messages.push(...(result.response.messages as ModelMessage[]))
    if (!result.toolCalls.length) {
      messages.push({
        role: "user",
        content: "Use a tool. Call finish when the change is done.",
      })
      await save()
      continue
    }
    const results: ModelMessage = { role: "tool", content: [] }
    for (const call of result.toolCalls) {
      const args = call.input as Record<string, unknown>

      const targets = [
        args.path,
        ...(call.toolName === "integrate_agent"
          ? (jobs.find((j) => j.id === args.id)?.files ?? [])
          : []),
        ...(Array.isArray(args.tests) ? args.tests : []),
        ...(Array.isArray(args.files) ? args.files : []),
        ...(typeof args.dir === "string" && args.dir !== "."
          ? [args.dir + "/file.ts"]
          : []),
      ].filter(
        (p): p is string => typeof p === "string" && projectPath.safeParse(p).success
      )
      activeScope = await scoped(targets)
      const allowed = activeScope.tools.includes(call.toolName)
      await appendEvent(
        input.taskId,
        "lead-scope:" + turn + ":" + call.toolCallId,
        "project_access",
        {
          model: input.spec,
          revision: input.parent,
          tool: call.toolName,
          allowed,
          paths: targets,
          rules: activeScope.rules.map((r) => r.path),
          skills: activeScope.skills.map((r) => r.path),
          permissions: activeScope.tools,
          message: `${call.toolName} · ${allowed ? "允许" : "项目限制"}`,
        }
      )
      const guidance = JSON.stringify([...activeScope.rules, ...activeScope.skills])
      const unseen =
        (call.toolName === "write_file" || call.toolName === "edit_file") &&
        guidance !== "[]" &&
        !dirtyScopes.has(guidance)
      if (unseen) {
        dirtyScopes.add(guidance)
        results.content.push({
          type: "tool-result",
          toolCallId: call.toolCallId,
          toolName: call.toolName,
          output: {
            type: "text",
            value:
              "Read this directory guidance before retrying the edit: " +
              guidance.slice(0, 10000),
          },
        })
        continue
      }
      if (!allowed) {
        results.content.push({
          type: "tool-result",
          toolCallId: call.toolCallId,
          toolName: call.toolName,
          output: { type: "text", value: "Tool disabled in the selected project scope" },
        })
        continue
      }
      if (call.toolName === "finish") {
        const integrated = checks.filter((c) => c.kind === "child_integration")
        if (integrated.length) {
          const tree = await gitText(["rev-parse", (await checkpoint()) + "^{tree}"])
          const required = [...new Set(integrated.map((c) => c.expected))]
          let blocked = false
          for (const expected of required) {
            if (
              integrated.some(
                (c) => c.tree === tree && c.expected === expected && c.status === "pass"
              )
            )
              continue
            const rerun = await runTool(input.lab, "run_check", {
              kind: "test",
              files: expected === "unit suite" ? [] : expected.split(", "),
            })
            checks.push({
              tree,
              kind: "child_integration",
              expected,
              status: rerun.ok ? "pass" : "fail",
              detail: redactSecrets(rerun.output).slice(-700),
            })
            if (!rerun.ok) {
              blocked = true
              results.content.push({
                type: "tool-result",
                toolCallId: call.toolCallId,
                toolName: call.toolName,
                output: {
                  type: "text",
                  value: "Integrated tests still fail: " + rerun.output,
                },
              })
              break
            }
          }
          if (blocked) continue
        }
        const summary = String(args.summary ?? "").slice(0, 2000)
        const check = await runTool(input.lab, "run_check", { kind: "typecheck" })
        input.log?.(`turn ${turn}: finish (typecheck ${check.ok ? "ok" : "failed"})`)
        if (check.ok || typecheckFailures >= 2) {
          const finished = { summary, turns: turn, finished: true, checks }
          await save(finished)
          return finished
        }
        typecheckFailures++
        results.content.push({
          type: "tool-result",
          toolCallId: call.toolCallId,
          toolName: call.toolName,
          output: {
            type: "text",
            value: `Typecheck fails; fix it before finishing:\n${check.output}`,
          },
        })
        continue
      }
      let outcome: { ok: boolean; output: string }
      try {
        if (
          call.toolName === "spawn_agent" ||
          call.toolName === "wait_agent" ||
          call.toolName === "list_subagents" ||
          call.toolName === "close_agent"
        ) {
          const value =
            call.toolName === "spawn_agent"
              ? await team.spawn(args, await checkpoint())
              : call.toolName === "wait_agent"
                ? await team.wait(args)
                : call.toolName === "close_agent"
                  ? await team.close(args)
                  : await team.list()
          outcome = { ok: true, output: JSON.stringify(value) }
        } else if (call.toolName === "integrate_agent") {
          const spec = (tools.integrate_agent.inputSchema as z.ZodObject).parse(args) as {
            id: string
            resolutions: z.infer<typeof resolution>[]
            tests: string[]
          }
          const child = await team.wait({ id: spec.id })
          if (child.status !== "completed" || !child.commit)
            throw Error("Editor has no completed change")
          const job = jobs.find((j) => j.id === spec.id)!
          const merged = await integrateRevision(
            await checkpoint(),
            child.commit,
            job.files,
            spec.resolutions
          )
          if (!merged.commit) {
            outcome = { ok: false, output: JSON.stringify(merged) }
          } else {
            const tree = await gitText(["rev-parse", merged.commit + "^{tree}"])
            const result = await verifyIntegrated(
              input.lab,
              merged.commit,
              async (head) => {
                await input.restore(head)
                commit = head
              },
              spec.tests
            )
            dirty = true
            checks.push({
              tree,
              kind: "child_integration",
              expected: spec.tests.join(", ") || "unit suite",
              status: result.ok ? "pass" : "fail",
              detail: redactSecrets(result.output).slice(-700),
            })
            outcome = {
              ok: result.ok,
              output: JSON.stringify({
                commit,
                child: child.commit,
                tests: spec.tests.length ? spec.tests : "all",
                result: result.output,
              }),
            }
          }
        } else if (call.toolName === "read_result") {
          const page = readResult(messages, args)
          outcome = { ok: !("error" in page), output: JSON.stringify(page) }
        } else if (call.toolName === "view_diff") {
          const base = args.base === "checkpoint" ? previous : input.parent
          outcome = {
            ok: true,
            output: clip(await patch(base, await checkpoint())) || "(no changes)",
          }
        } else if (
          call.toolName === "preview_web" ||
          (call.toolName === "run_check" && args.kind !== "format")
        ) {
          const revision = await checkpoint(),
            tree = await gitText(["rev-parse", `${revision}^{tree}`])
          const probe = call.toolName === "preview_web" ? previewInput.parse(args) : null
          const expected = probe
            ? `${probe.path}：包含「${probe.contains}」${probe.absent ? `，不含「${probe.absent}」` : ""}`
            : String(
                args.expectation ??
                  `${args.kind}: ${((args.files ?? []) as string[]).join(" ")}`
              ).slice(0, 500)
          let observed = true
          try {
            outcome = probe
              ? await input.preview.check(revision, tree, probe)
              : await runTool(input.lab, call.toolName, args)
          } catch (error) {
            observed = false
            outcome = {
              ok: false,
              output: error instanceof Error ? error.message : String(error),
            }
          }
          checks.push({
            tree,
            kind: probe ? "web" : String(args.kind),
            expected: redactSecrets(expected),
            status: !observed ? "unverified" : outcome.ok ? "pass" : "fail",
            detail: redactSecrets(outcome.output).slice(-700),
          })
          if (checks.length > 24) checks.shift()
          // A test is executable project code; capture its resulting source before later tools.
          if (!probe) dirty = true
        } else {
          outcome = await runTool(input.lab, call.toolName, args)
          if (["edit_file", "write_file", "run_check"].includes(call.toolName))
            dirty = true
        }
      } catch (error) {
        outcome = {
          ok: false,
          output: error instanceof Error ? error.message : String(error),
        }
      }
      const target = args.path ?? args.dir ?? args.kind
      progress.push(
        `${call.toolName}${typeof target === "string" ? ` ${target}` : ""}${typeof args.offset === "number" ? ` from line ${args.offset}` : ""}${typeof args.pattern === "string" ? ` pattern ${args.pattern}` : ""}: ${outcome.ok ? "ok" : "failed"}`
      )
      input.log?.(`turn ${turn}: ${progress.at(-1)}`)
      results.content.push({
        type: "tool-result",
        toolCallId: call.toolCallId,
        toolName: call.toolName,
        output: {
          type: "text",
          value: `${outcome.ok ? "" : "ERROR: "}${outcome.output}`,
        },
      })
    }
    if ((results.content as unknown[]).length) messages.push(results)
    await save()
  }
  return {
    summary: "改造者用完了这一轮的步数，没有说完成" + notes(),
    turns: Number.isFinite(maxTurns) ? maxTurns : journal.turn,
    checks,
    finished: false,
  }
}
