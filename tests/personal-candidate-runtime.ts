// Real isolated Worker, workstation files, independent Chromium and manual comparison.
import assert from "node:assert/strict"
import { randomBytes, randomUUID, createHash } from "node:crypto"
import { execFileSync } from "node:child_process"
import { mkdir, writeFile } from "node:fs/promises"
import { writeFileSync } from "node:fs"
import { createServer } from "node:http"
import path from "node:path"
import pg from "pg"
import { personalFixtureFiles } from "./helpers/personal-agent-fixture"

assert.equal(process.platform, "linux", "Run this suite on Linux with Docker")
process.loadEnvFile(".env")
const images = {
  web: process.env.PERSONAL_WEB_IMAGE!,
  worker: process.env.PERSONAL_WORKER_IMAGE!,
}
assert(images.web && images.worker, "Provide the images built from this test source")
const database = `agent_personal_candidate_${randomUUID().replaceAll("-", "")}`
const directory = path.resolve("data/experiments", database)
await mkdir(directory, { recursive: true })
const url = new URL(process.env.DATABASE_URL!)
const admin = new pg.Client({ connectionString: url.toString() })
await admin.connect()
await admin.query(`CREATE DATABASE "${database}"`)
url.pathname = `/${database}`
Object.assign(process.env, {
  DATABASE_URL: url.toString(),
  INSTALL_ID: randomUUID(),
  EVOLUTION_DIR: path.join(directory, "evolution"),
  WORKSTATION_IMAGE: "owndesk-workstation:0.7.0",
  WORKSTATION_IDLE_MINUTES: "0",
})
const key = randomBytes(24).toString("base64url"),
  errors: string[] = [],
  checks: string[] = []
let calls = 0,
  passed = false
function messageText(content: any): string {
  return typeof content === "string"
    ? content
    : Array.isArray(content)
      ? content
          .filter((part) => part.type === "text")
          .map((part) => part.text)
          .join("\n")
      : ""
}
function toolCalls(messages: any[]) {
  return messages
    .flatMap((m) => m.tool_calls ?? [])
    .map((call) => ({
      name: call.function.name,
      args: JSON.parse(call.function.arguments),
    }))
}
const model = createServer((request, response) => {
  void (async () => {
    if (request.headers.authorization !== `Bearer ${key}`)
      throw new Error("Fixture authorization mismatch")
    let raw = ""
    for await (const chunk of request) raw += chunk
    const input = JSON.parse(raw)
    assert.equal(input.model, "personal-fixture")
    calls++
    const user = input.messages
      .filter((m: any) => m.role === "user")
      .map((m: any) => messageText(m.content))
      .join("\n")
    const system = input.messages
      .filter((m: any) => m.role === "system")
      .map((m: any) => messageText(m.content))
      .join("\n")
    const previous = toolCalls(input.messages)
    let name: string, args: Record<string, unknown>
    if (input.tools.some((t: any) => t.function.name === "submit")) {
      name = "submit"
      if (user.startsWith("Design two independent")) {
        const make = (label: string, unit: number, quantity: number) => ({
          prompt: `Use the selected report manual to create manual-report.json with totals=[{id,total}], total=unit*quantity, from these synthetic inputs. Manual evaluation inputs: ${JSON.stringify([{ id: label, unit, quantity }])}`,
          checks: [
            {
              name: "manual-specific total",
              file: "manual-report.json",
              format: "json",
              path: ["totals"],
              equals: [{ id: label, total: unit * quantity }],
              required: true,
            },
          ],
        })
        args = {
          development: make("development", 12, 3),
          holdout: make("holdout", 19, 4),
        }
      } else if (user.startsWith("Make one focused revision")) {
        const base = JSON.parse(
          user.split("Current manual: ")[1].split("\nRequested change:")[0]
        )
        args = { ...base, body: base.body + "\nVerify totals independently." }
      } else {
        const revised = JSON.parse(user.split("\nRevised: ")[1])
        args = {
          passed: revised.body.includes("Verify totals independently."),
          reason:
            "The actual revised text adds independent total verification and keeps the original steps.",
        }
      }
    } else {
      const selected = /The owner selected ([a-f0-9-]{36});/.exec(system)?.[1]
      const taskContent = input.messages.find(
        (m: any) =>
          m.role === "user" &&
          messageText(m.content) &&
          /Attachments: |Note: |Preview inputs: |Manual evaluation inputs: /.test(
            messageText(m.content)
          )
      )?.content
      const prompt = messageText(taskContent)
      assert(prompt, "A synthetic task prompt must be present")
      const files = personalFixtureFiles(prompt)
      if (selected && !previous.some((call) => call.name === "load_manual")) {
        name = "load_manual"
        args = { id: selected }
      } else {
        // An old manual produces a wrong computed total; the changed text must be loaded to fix it.
        if (
          prompt.includes("Attachments: ") &&
          !system.includes("Verify totals independently.")
        ) {
          const lines = files.get("comparison.csv")!.toString().split("\n"),
            row = lines[1].split(",")
          row[3] = String(Number(row[3]) + 1)
          lines[1] = row.join(",")
          files.set("comparison.csv", Buffer.from(lines.join("\n")))
        }
        if (
          prompt.includes("Manual evaluation inputs: ") &&
          !system.includes("Verify totals independently.")
        ) {
          const result = JSON.parse(files.get("manual-report.json")!.toString())
          result.totals[0].total += 1
          files.set("manual-report.json", Buffer.from(JSON.stringify(result)))
        }
        const root = `/home/agent/Personal/${createHash("sha512").update(prompt).digest("hex").slice(0, 16)}`
        const written = new Set(
          previous
            .filter((call) => call.name === "fs_write")
            .map((call) => call.args.path)
        )
        const remaining = [...files].find(([file]) => !written.has(`${root}/${file}`))
        const shells = previous.filter((call) => call.name === "shell")
        if (remaining) {
          name = "fs_write"
          args = {
            path: `${root}/${remaining[0]}`,
            content: remaining[1].toString("utf8"),
          }
        } else if (files.has("preview.html") && !shells.length) {
          name = "shell"
          args = {
            command: `python3 -m http.server 18955 --bind 127.0.0.1 --directory '${root}' >/tmp/personal-preview.log 2>&1 & echo $! > '${root}/preview.pid'`,
          }
        } else if (
          files.has("preview.html") &&
          !previous.some((call) => call.name === "browser_open")
        ) {
          name = "browser_open"
          args = { url: "http://127.0.0.1:18955/preview.html" }
        } else if (
          files.has("preview.html") &&
          !previous.some((call) => call.name === "browser_observe")
        ) {
          name = "browser_observe"
          args = {}
        } else if (files.has("preview.html") && shells.length < 2) {
          name = "shell"
          args = {
            command: `kill "$(cat '${root}/preview.pid')" && rm '${root}/preview.pid'`,
          }
        } else {
          name = "complete_task"
          args = {
            summary: "Synthetic files delivered; local preview closed.",
            files: [...files.keys()].map((file) => ({
              name: file,
              path: `${root}/${file}`,
            })),
          }
        }
      }
    }
    response.writeHead(200, { "Content-Type": "application/json" }).end(
      JSON.stringify({
        id: randomUUID(),
        object: "chat.completion",
        created: 1,
        model: input.model,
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
                  function: { name, arguments: JSON.stringify(args) },
                },
              ],
            },
          },
        ],
        usage: { prompt_tokens: 100, completion_tokens: 30 },
      })
    )
  })().catch((error) => {
    errors.push(error.message)
    console.error("Local fixture:", error.message)
    response
      .writeHead(500, { "Content-Type": "application/json" })
      .end(JSON.stringify({ error: { message: "Local fixture failed" } }))
  })
})
model.listen(0, "127.0.0.1")
await new Promise<void>((resolve) => model.once("listening", resolve))
const port = (model.address() as { port: number }).port
try {
  execFileSync(process.execPath, ["--import", "tsx", "scripts/migrate.ts"], {
    env: process.env,
    stdio: "pipe",
  })
  const { pool } = await import("@/db")
  const { closeDurableClient } = await import("@/lib/durable")
  const { setSetting } = await import("@/lib/config")
  const { setEvolutionEnabled, readImprovement } = await import("@/lib/evolution/store")
  const { startManualImprovement, runManualRound, manualHistory, rollbackManual } =
    await import("@/lib/evolution/manual-evolution")
  const { adoptImprovement } = await import("@/lib/evolution/improvements")
  const { readPersonalSuite, checkPersonalPreview } =
    await import("@/lib/evolution/personal-evaluation")
  const {
    startCandidateStack,
    removeCandidateStack,
    CandidateSession,
    verifyCandidateWorkstation,
  } = await import("@/lib/evolution/evaluator")
  const { startReviewBrowser } = await import("@/lib/evolution/browser")
  const { docker, dockerRaw } = await import("@/lib/docker")
  const { db } = await import("@/db")
  const { objectives } = await import("@/db/schema")
  const { eq } = await import("drizzle-orm")
  const owner = "personal-candidate-owner",
    agent = randomUUID(),
    manualId = randomUUID(),
    repo = path.join(process.env.EVOLUTION_DIR!, "versions.git")
  execFileSync("git", ["init", "--bare", "-q", repo])
  const tree = execFileSync("git", ["--git-dir", repo, "mktree"], {
    input: "",
    encoding: "utf8",
  }).trim()
  const commit = execFileSync(
    "git",
    [
      "--git-dir",
      repo,
      "-c",
      "user.name=Test",
      "-c",
      "user.email=test@localhost",
      "commit-tree",
      tree,
      "-m",
      "personal baseline",
    ],
    { encoding: "utf8" }
  ).trim()
  execFileSync("git", ["--git-dir", repo, "update-ref", "refs/heads/upstream", commit])
  await pool.query(
    "INSERT INTO owners(id,user_id,time_zone,created_at) VALUES(1,$1,'UTC',now())",
    [owner]
  )
  await pool.query(
    "INSERT INTO agents(id,name,role,glyph,model,created_at,updated_at) VALUES($1,'Personal','Companion','test','custom/personal-fixture',now(),now())",
    [agent]
  )
  await (
    await import("@/lib/companion/store")
  ).updateCompanion(owner, agent, { typingPace: "off" })
  await pool.query(
    "INSERT INTO agent_versions(id,label,source_revision,git_commit,web_image_id,worker_image_id,images,status,created_at) VALUES('base','base',$1,$1,$2,$3,$4,'active',now())",
    [commit, images.web, images.worker, JSON.stringify(images)]
  )
  await setSetting("provider.custom.baseUrl", `http://127.0.0.1:${port}/v1`)
  await setSetting("provider.custom.apiKey", key)
  await setSetting(
    "pricing.custom",
    JSON.stringify({ "custom/personal-fixture": { input: 0, output: 0 } })
  )
  await setEvolutionEnabled(true)
  const manual = {
    id: manualId,
    ownerId: owner,
    name: "Synthetic reports",
    description: "Handle synthetic report tasks",
    body: "Create the requested report and preview. Keep useful source references.",
    sourceTaskId: randomUUID(),
    sourceVerification: "program_checked",
    parameters: [],
    humanInvolvement: false,
    enabled: true,
    savedAt: new Date().toISOString(),
  }
  await pool.query("INSERT INTO settings(key,value,updated_at) VALUES($1,$2,now())", [
    `manual.${manualId}`,
    JSON.stringify(manual),
  ])
  const objective = await startManualImprovement(
    owner,
    agent,
    manualId,
    "Verify quote totals independently while retaining meeting and preview behavior",
    randomUUID()
  )
  const taskId = randomUUID()
  await pool.query(
    "INSERT INTO tasks(id,owner_id,agent_id,source,request_key,request_payload,goal,status,completion_contract,config_snapshot,budget,objective_id,created_at,updated_at) VALUES($1,$2,$3,'improvement',$1,'{}','revise manual','running','{}','{}','{}',$4,now(),now())",
    [taskId, owner, agent, objective.id]
  )
  const { redactSecrets } = await import("@/lib/redact-secrets")
  const log = (line: string) => {
    console.log(line)
    if (!line.includes(": blocked")) return
    const names = execFileSync(
      "docker",
      [
        "ps",
        "-a",
        "--filter",
        `label=owndesk.lab=${process.env.INSTALL_ID}`,
        "--format",
        "{{.Names}}",
      ],
      { encoding: "utf8" }
    )
      .trim()
      .split("\n")
      .filter(Boolean)
    for (const name of names) {
      let diagnostic = execFileSync("docker", ["logs", "--tail", "70", name], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
      })
      if (name.endsWith("-postgres")) {
        diagnostic +=
          "\nFailed DBOS steps:\n" +
          execFileSync(
            "docker",
            [
              "exec",
              name,
              "psql",
              "-At",
              "-U",
              "agent",
              "-d",
              "personal_agent",
              "-c",
              "SELECT function_name,error FROM dbos.operation_outputs WHERE error IS NOT NULL ORDER BY function_id",
            ],
            { encoding: "utf8" }
          )
      }
      if (name.includes("-ws-")) {
        diagnostic +=
          "\nState: " +
          execFileSync("docker", ["inspect", "--format", "{{json .State}}", name], {
            encoding: "utf8",
          })
        diagnostic +=
          "\nInternal logs:\n" +
          execFileSync(
            "docker",
            [
              "exec",
              name,
              "bash",
              "-lc",
              'for log in /tmp/owndesk/*.log; do echo ${log##*/}; tail -n 25 "$log"; done; ss -ltnp; ps -eo pid,comm',
            ],
            { encoding: "utf8" }
          )
      }
      writeFileSync(
        path.join(directory, `blocked-${name}.log`),
        redactSecrets(diagnostic)
      )
    }
    throw new Error(`Real candidate task blocked: ${line}`)
  }
  const getObjective = async () =>
    (await db.select().from(objectives).where(eq(objectives.id, objective.id)))[0]
  const probeKey = `personal-bootstrap-${taskId}`
  const probe = await startCandidateStack({
    key: probeKey,
    images,
    workstation: true,
    objective: getObjective,
    taskId,
    spec: "custom/personal-fixture",
    onBlocked: async (reason) => {
      throw new Error(reason)
    },
    log,
  })
  try {
    await verifyCandidateWorkstation(probe)
    checks.push(
      "candidate Worker provisions a cold fixed-image workstation and captures a real desktop"
    )
  } catch (error) {
    log(`bootstrap: blocked: ${error instanceof Error ? error.message : String(error)}`)
    throw error
  } finally {
    await removeCandidateStack(probeKey, probe.gateway)
  }
  const cancelled = async () => false
  const outcome = await runManualRound({
    improvement: (await readImprovement(objective.id))!,
    roundNo: 1,
    taskId,
    spec: "custom/personal-fixture",
    objective: getObjective,
    cancelled,
    log,
  })
  assert.equal(outcome.achieved, true)
  const comparison = outcome.candidate.evaluation!.personal!
  assert.equal(comparison.baseline.results.length, 8)
  assert.equal(comparison.candidate.results.length, 8)
  assert.equal(comparison.baselineSummary.passed, false)
  assert.equal(comparison.candidateSummary.passed, true)
  assert.equal(comparison.decision, "improved")
  assert(
    comparison.candidate.results.every((result) =>
      result.checks.every((check) => check.passed)
    )
  )
  assert(
    comparison.candidate.results.every((result) =>
      result.artifacts.every((file) => file.bytes === Buffer.byteLength(file.content))
    )
  )
  const beforeReplay = calls
  const resumed = await runManualRound({
    improvement: (await readImprovement(objective.id))!,
    roundNo: 1,
    taskId,
    spec: "custom/personal-fixture",
    objective: getObjective,
    cancelled: async () => false,
    log,
  })
  assert.equal(calls, beforeReplay)
  assert.deepEqual(resumed.candidate.personalRun, outcome.candidate.personalRun)
  await adoptImprovement(owner, objective.id, outcome.candidate.versionId)
  assert.equal((await manualHistory(owner, manualId)).length, 2)
  const rollback = await rollbackManual(owner, manualId, 1, 2)
  assert.equal(rollback.body, manual.body)
  assert.equal(rollback.revision, 3)
  checks.push(
    "16 real candidate tasks delivered files; selected manual receipts verified; old wrong totals fail and new totals pass; held-out tasks and Chromium previews pass"
  )
  checks.push(
    "sealed manual round resumes with the same task/results and zero model replays; apply and historical rollback preserve the active code version"
  )
  const uiKey = `personal-ui-${taskId}`
  const stack = await startCandidateStack({
    key: uiKey,
    images,
    workstation: false,
    objective: getObjective,
    taskId,
    spec: "custom/personal-fixture",
    onBlocked: async (reason) => {
      throw new Error(reason)
    },
    log,
  })
  let browser: Awaited<ReturnType<typeof startReviewBrowser>> | undefined
  try {
    const session = new CandidateSession(stack)
    await session.signIn()
    const suite = await readPersonalSuite(objective.id, owner),
      test = suite.cases.find((test) => test.preview)!
    const html = personalFixtureFiles(test.prompt).get("preview.html")!
    const wrong = Buffer.from(
      html
        .toString()
        .replace(
          "entry.hidden=Boolean(filter.value && entry.dataset.date!==filter.value)",
          "entry.hidden=false"
        )
    )
    assert.equal((await checkPersonalPreview(stack, test, wrong)).passed, false)
    const history = await manualHistory(owner, manualId)
    const state = (await readImprovement(objective.id))!
    const sql = `INSERT INTO settings(key,value,updated_at) SELECT 'manual.${manualId}',jsonb_set('${JSON.stringify(rollback).replaceAll("'", "''")}'::jsonb,'{ownerId}',to_jsonb((SELECT user_id FROM owners LIMIT 1)))::text,now() ON CONFLICT(key) DO UPDATE SET value=excluded.value;
      INSERT INTO settings(key,value,updated_at) VALUES('evolution.manual-history.${manualId}','${JSON.stringify(history).replaceAll("'", "''")}',now());
      INSERT INTO settings(key,value,updated_at) SELECT 'evolution.improvement.${objective.id}',jsonb_set('${JSON.stringify(state).replaceAll("'", "''")}'::jsonb,'{ownerId}',to_jsonb((SELECT user_id FROM owners LIMIT 1)))::text,now();`
    const seed = await dockerRaw(
      [
        "exec",
        "-i",
        stack.containers.postgres,
        "psql",
        "-v",
        "ON_ERROR_STOP=1",
        "-q",
        "-U",
        "agent",
        "-d",
        "personal_agent",
      ],
      { input: sql }
    )
    assert.equal(seed.exitCode, 0)
    browser = await startReviewBrowser(stack)
    const context = await browser.browser.newContext({
      viewport: { width: 1280, height: 900 },
      serviceWorkers: "block",
    })
    await context.route("**/*", (route) =>
      new URL(route.request().url()).origin === stack.appUrl
        ? route.continue()
        : route.abort()
    )
    await context.addCookies(
      session.cookie
        .split("; ")
        .filter(Boolean)
        .map((pair) => ({
          name: pair.slice(0, pair.indexOf("=")),
          value: pair.slice(pair.indexOf("=") + 1),
          url: stack.appUrl,
        }))
    )
    const page = await context.newPage()
    await page.goto(`${stack.appUrl}/improvements`, { waitUntil: "networkidle" })
    assert(await page.getByText("日常任务比较", { exact: false }).count())
    assert.equal(await page.getByRole("button", { name: "试用", exact: true }).count(), 0)
    await page.screenshot({
      path: path.join(directory, "comparison.png"),
      fullPage: true,
    })
    await page.goto(`${stack.appUrl}/manuals`, { waitUntil: "networkidle" })
    await page.getByText("改进手册与修订历史", { exact: false }).click()
    const restored = page.waitForResponse(
      (response) =>
        response.url().includes("/api/manuals/evolution") &&
        response.request().method() === "POST"
    )
    await page.getByRole("button", { name: "恢复这份手册", exact: true }).first().click()
    assert.equal((await restored).status(), 200)
    const manuals = await (await session.request("GET", "/api/manuals")).json()
    assert.equal(manuals.find((manual: any) => manual.id === manualId).revision, 4)
    await page.screenshot({
      path: path.join(directory, "manual-history.png"),
      fullPage: true,
    })
    assert.equal(errors.length, 0)
    await context.close()
    checks.push(
      "independent Chromium rejects a nonfiltering preview; actual comparison/manual pages render and the history rollback button writes a new revision"
    )
  } finally {
    await browser?.close()
    await removeCandidateStack(uiKey, stack.gateway)
  }
  for (const kind of ["ps", "volume", "network"]) {
    const args = kind === "ps" ? ["ps", "-aq"] : [kind, "ls", "-q"]
    const resources = (
      await docker([...args, "--filter", `label=owndesk.lab=${process.env.INSTALL_ID}`])
    ).stdout
      .toString()
      .trim()
    assert.equal(resources, "", `No ${kind} resources may remain`)
  }
  const result = {
    passed: true,
    checks,
    objectiveId: objective.id,
    taskId,
    calls,
    cloudCalls: 0,
    comparison,
    activeVersion: "base",
    cleanup: { containers: 0, volumes: 0, networks: 0 },
  }
  await writeFile(path.join(directory, "result.json"), JSON.stringify(result, null, 2))
  console.log(JSON.stringify({ passed: true, checks, directory, taskId, calls }, null, 2))
  await closeDurableClient()
  await pool.end()
  passed = true
} finally {
  model.closeAllConnections()
  await new Promise<void>((resolve) => model.close(() => resolve()))
  if (passed) await admin.query(`DROP DATABASE "${database}" WITH (FORCE)`)
  await admin.end()
}
