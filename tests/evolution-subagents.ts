// Run against an empty migrated subagent_probe. No external credentials or model calls.
import assert from "node:assert/strict"
import { once } from "node:events"
import { randomUUID } from "node:crypto"
import { createServer } from "node:http"
import { execFileSync } from "node:child_process"
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises"
import path from "node:path"
import os from "node:os"
import { createOpenAICompatible } from "@ai-sdk/openai-compatible"
assert.equal(new URL(process.env.DATABASE_URL!).pathname, "/subagent_probe")
const root = await mkdtemp(path.join(os.tmpdir(), "owndesk-subagents-"))
process.env.EVOLUTION_DIR = root
const { pool } = await import("@/db"),
  { createObjective } = await import("@/lib/objectives"),
  { setCustomPrice } = await import("@/lib/spend"),
  { childTeam, createChildRunner, sourceLines } =
    await import("@/lib/evolution/subagents")
type Job = import("@/lib/evolution/subagents").ChildJob
const file = "lib/contract.ts",
  other = "tests/contract.test.ts",
  old = "export const term = 30",
  changed = "export const term = 45"
const { promise: release, resolve: go } = Promise.withResolvers<void>()
const calls: string[] = []
const faults: string[] = []
const directed = new Set<string>()
const server = createServer((req, res) => {
  void (async () => {
    const parts = []
    for await (const p of req) parts.push(p)
    const body = JSON.parse(Buffer.concat(parts).toString())
    let tool: string, args: unknown
    if (
      body.tools.some(
        (t: { function: { name: string } }) => t.function.name === "spawn_agent"
      )
    ) {
      const prior = body.messages.filter((m: { role: string }) => m.role === "tool")
      if (!prior.length) {
        tool = "spawn_agent"
        args = { role: "test_planner", brief: "plan checks", files: [other] }
      } else if (prior.length === 1) {
        tool = "wait_agent"
        args = { id: JSON.parse(prior[0].content).id }
      } else {
        if (!prior.at(-1).content.includes("Test the previous terms"))
          faults.push("parent did not receive child report")
        tool = "list_subagents"
        args = {}
      }
    } else {
      const job = JSON.parse(
        body.messages.find((m: { role: string }) => m.role === "user").content
      )
      if (JSON.stringify(body.messages).includes("ONLY-TARGET-A")) directed.add(job.brief)
      const isTest = job.brief === "plan checks",
        name = isTest ? other : file
      const seen = body.messages
        .filter((m: { role: string }) => m.role === "tool")
        .map((m: { content: string }) => m.content)
      calls.push(job.brief)
      if (job.brief === "edit terms") {
        const n = seen.length
        tool = n === 0 ? "edit_file" : n === 1 ? "read_lines" : "report"
        args =
          n === 0
            ? { path: file, before: "30", after: "60" }
            : n === 1
              ? { path: file, start: 1 }
              : { summary: "Edited contract", sources: [{ path: file, line: 1 }] }
        if (n === 2) assert(seen.some((x: string) => x.includes("60")))
      } else {
        if (
          !body.tools.every((t: { function: { name: string } }) =>
            ["read_lines", "report"].includes(t.function.name)
          )
        )
          faults.push("excess authority")
        if (
          body.messages.some(
            (m: { content: unknown }) =>
              typeof m.content === "string" &&
              m.content.includes(isTest ? "trace entry" : "plan checks")
          )
        )
          faults.push("context crossover")
        await release
        tool = "read_lines"
        args = { path: name, start: 1 }
        if (!seen.length && !isTest) {
          tool = "report"
          args = { summary: "premature", sources: [{ path: name, line: 1 }] }
        } else if (seen.some((s: string) => s.includes("1: "))) {
          tool = "report"
          args = {
            summary: isTest ? "Test the previous terms" : "Trace the contract definition",
            sources: [{ path: name, line: 1 }],
          }
          if (!isTest && !seen.some((s: string) => s.includes(old)))
            faults.push("read mutable working tree")
        }
      }
    }
    res.writeHead(200, { "Content-Type": "application/json" })
    res.end(
      JSON.stringify({
        id: randomUUID(),
        object: "chat.completion",
        created: 1,
        model: "fixture",
        choices: [
          {
            index: 0,
            finish_reason: "tool_calls",
            message: {
              role: "assistant",
              content: null,
              tool_calls: [
                {
                  id: randomUUID(),
                  type: "function",
                  function: { name: tool, arguments: JSON.stringify(args) },
                },
              ],
            },
          },
        ],
        usage: { prompt_tokens: 30, completion_tokens: 12, total_tokens: 42 },
      })
    )
  })().catch(() => res.writeHead(500).end())
})
server.listen(0, "127.0.0.1")
await once(server, "listening")
const a = server.address()
assert(a && typeof a === "object")
const model = createOpenAICompatible({
  name: "fixture",
  baseURL: "http://127.0.0.1:" + a.port + "/v1",
  apiKey: "fixture",
}).chatModel("fixture")
const git = (...args: string[]) =>
  execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim()
const spec = "custom/subagent-fixture",
  taskId = randomUUID(),
  owner = "probe-owner",
  agent = randomUUID()
try {
  git("init", "-q")
  await mkdir(path.join(root, "lib"))
  await mkdir(path.join(root, "tests"))
  await writeFile(path.join(root, file), old)
  await writeFile(path.join(root, other), "// verify the term")
  git("add", ".")
  git(
    "-c",
    "user.name=Fixture",
    "-c",
    "user.email=fixture@example.test",
    "commit",
    "-qm",
    "initial"
  )
  const revision = git("rev-parse", "HEAD")
  git("clone", "--bare", "-q", ".", "versions.git")
  await pool.query("INSERT INTO owners(id,user_id,created_at) VALUES(1,$1,now())", [
    owner,
  ])
  await pool.query(
    "INSERT INTO agents(id,name,role,glyph,model,instructions,created_at,updated_at) VALUES($1,'fixture','developer','f',$2,'',now(),now())",
    [agent, spec]
  )
  await setCustomPrice(spec, { input: 1, output: 1 })
  const objective = await createObjective(
    owner,
    {
      agentId: agent,
      title: "Inspect",
      objective: "Investigate",
      doneCriteria: "Cited reports",
      budget: { roundMaxSteps: 16 },
    },
    "improvement:" + randomUUID()
  )
  await pool.query(
    "INSERT INTO tasks(id,owner_id,agent_id,source,request_key,request_payload,goal,status,completion_contract,config_snapshot,budget,objective_id,created_at,updated_at) VALUES($1,$2,$3,'improvement',$1,'{}','probe','running','{}','{}','{}',$4,now(),now())",
    [taskId, owner, agent, objective.id]
  )
  await pool.query(
    "INSERT INTO objective_rounds(id,objective_id,round_no,input,task_id,started_at) VALUES($1,$2,1,'{}',$3,now())",
    [randomUUID(), objective.id, taskId]
  )
  const jobs: Job[] = []
  const { trackedLabChild, labOwnerControl, labNotes } =
    await import("@/lib/evolution/lab-child-control")
  const run = createChildRunner({
    taskId,
    spec,
    model,
    cancelled: async () => false,
    guidance: (id, after) => labNotes(taskId, id, after),
  })
  const team = childTeam(taskId, jobs, (job, signal) =>
    trackedLabChild(taskId, spec, job, signal, (s) => run(job, s))
  )
  const one = await team.spawn(
      { role: "explorer", brief: "trace entry", files: [file] },
      revision
    ),
    two = await team.spawn(
      { role: "test_planner", brief: "plan checks", files: [other] },
      revision
    )
  assert.equal((await team.list()).filter((j) => j.status === "running").length, 2)
  await labOwnerControl(taskId, {
    action: "guide",
    id: one.id,
    requestId: randomUUID(),
    text: "ONLY-TARGET-A",
  })
  await writeFile(path.join(root, file), changed)
  go()
  const reports = await Promise.all([team.wait(one), team.wait(two)])
  assert(reports.every((r) => r.status === "completed"))
  assert.equal(
    reports[0].status === "completed" && reports[0].report.sources[0].path,
    file
  )
  assert.deepEqual(faults, [])
  assert.deepEqual([...directed], ["trace entry"])
  assert.equal(calls.length, 5)
  await assert.rejects(team.wait({ id: randomUUID() }))
  await assert.rejects(sourceLines(revision, "../.env", 1))
  const restored = childTeam(taskId, structuredClone(jobs), async () => {
    throw Error("unexpected replay")
  })
  assert.deepEqual(await restored.wait(one), reports[0])
  const n = async () =>
    Number(
      (
        await pool.query(
          "SELECT count(*) n FROM task_model_attempts WHERE task_id=$1 AND segment_no=4",
          [taskId]
        )
      ).rows[0].n
    )
  assert.equal(await n(), 5)
  await pool.query(
    "UPDATE tasks SET budget=jsonb_build_object('maxSteps',5) WHERE id=$1",
    [taskId]
  )
  const limit = await team.spawn(
    { role: "explorer", brief: "over budget", files: [file] },
    revision
  )
  assert.equal((await team.wait(limit)).status, "failed")
  assert.equal(await n(), 5)
  assert.equal(calls.length, 5)
  process.env.CUSTOM_BASE_URL = "http://127.0.0.1:" + a.port + "/v1"
  process.env.CUSTOM_API_KEY = "fixture"
  await pool.query("UPDATE tasks SET budget='{}'::jsonb WHERE id=$1", [taskId])
  const { runReformer, reformerJournal } = await import("@/lib/evolution/reformer")
  const { developmentPreview } = await import("@/lib/evolution/dev-preview")
  const logs: string[] = []
  const parentResult = await runReformer({
    taskId,
    objective,
    spec,
    brief: "Ask a test planner then collect its report.",
    rules: "",
    parent: revision,
    lab: { name: "no-container-needed" },
    preview: developmentPreview("unused"),
    journal: await reformerJournal(taskId, revision),
    restore: async (c) => assert.equal(c, revision),
    capture: async () => {
      throw Error("a read-only child must not dirty source")
    },
    maxTurns: 3,
    log: (t) => logs.push(t),
    cancelled: async () => false,
  })
  assert.equal(parentResult.turns, 3)
  assert(logs.some((l) => l.includes("wait_agent: ok")))
  assert.deepEqual(faults, [])
  assert.equal((await reformerJournal(taskId, revision)).last?.state.children?.length, 1)
  console.log(
    "PASS: real reformer spawned child, waited and received its report in the next parent model turn."
  )
  const editor = await team.spawn(
    { role: "editor", brief: "edit terms", files: [file] },
    revision
  )
  const done = await team.wait(editor)
  assert(done.status === "completed" && done.commit)
  assert.equal((await sourceLines(done.commit, file, 1))[0][1], "export const term = 60")
  assert.equal((await sourceLines(revision, file, 1))[0][1], old)
  const { sourceReview } = await import("@/lib/evolution/source-review")
  const { writeImprovement, readImprovement, setEvolutionEnabled } =
    await import("@/lib/evolution/store")
  await setEvolutionEnabled(true)
  const now = new Date().toISOString()
  await writeImprovement({
    objectiveId: objective.id,
    ownerId: owner,
    agentId: agent,
    title: "Inspect",
    request: "Review contract",
    checklist: ["Check term"],
    baseVersionId: null,
    baseCommit: revision,
    status: "working",
    createdAt: now,
    updatedAt: now,
    candidates: [
      {
        roundNo: 1,
        branch: "candidate",
        parent: revision,
        commit: done.commit,
        taskId,
        phase: "done",
      },
    ],
  })
  const base = { objectiveId: objective.id, roundNo: 1 }
  const listing = await sourceReview(owner, { ...base, action: "files" })
  assert("files" in listing && listing.files?.[0].path === file)
  const diff = await sourceReview(owner, { ...base, action: "diff", path: file })
  assert(
    "lines" in diff && diff.lines?.some((l) => l.next === 1 && l.text.includes("60"))
  )
  const note = {
    ...base,
    path: file,
    head: done.commit,
    action: "comment",
    side: "new",
    line: 1,
    note: "Double-check the units",
    requestId: randomUUID(),
  }
  await assert.rejects(sourceReview("wrong", note))
  await assert.rejects(sourceReview(owner, { ...note, head: revision }))
  await assert.rejects(sourceReview(owner, { ...note, line: 10 }))
  const forked = await sourceReview(owner, note)
  assert("objectiveId" in forked)
  assert.equal((await readImprovement(forked.objectiveId))?.fork?.commit, done.commit)
  assert.deepEqual(await sourceReview(owner, note), forked)
  console.log(
    "PASS: editor private commit, anchored diff and owner feedback fork; original unchanged, stale/foreign/invalid line rejected and replay idempotent."
  )
  console.log(
    "PASS: independent contexts; overlapping lifetimes; frozen sources; rejected premature citation; child reports; receipt replay; shared PostgreSQL budget (5 calls, no sixth)."
  )
} finally {
  go()
  server.closeAllConnections()
  server.close()
  await pool.end()
  if (process.argv.includes("--keep-ui-fixture"))
    console.log("REVIEW_FIXTURE_ROOT=" + root)
  else await rm(root, { recursive: true, force: true })
}
