// Run only against disposable team_probe, with a synthetic owner and no other workers.
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { createServer } from "node:http"
import { once } from "node:events"
import { setTimeout as delay } from "node:timers/promises"
import { chromium } from "playwright"
import { DBOS } from "@dbos-inc/dbos-sdk"
import { pool, db } from "@/db"
import { eq } from "drizzle-orm"
import { tasks } from "@/db/schema"
import { teamRound } from "@/worker/team-round"
import { env } from "@/lib/env"
import { saveTeam, teams, teamHistory } from "@/lib/teams"
import { submitTask } from "@/lib/tasks"
import { setSettings } from "@/lib/config"
import {
  APPLICATION_NAME,
  APPLICATION_VERSION,
  TASK_QUEUE,
  closeDurableClient,
} from "@/lib/durable"
import "@/worker/workflow"

assert.equal(new URL(env.DATABASE_URL).pathname, "/team_probe")
assert.equal(new URL(env.APP_URL).hostname, "127.0.0.1")
const password = process.env.LIBRARY_TEST_PASS
assert(password)
const {
  rows: [{ user_id: owner }],
} = await pool.query("SELECT user_id FROM owners")
const provider = ["provider.custom.apiKey", "provider.custom.baseUrl"] as const
assert.equal(
  (await pool.query("SELECT key FROM settings WHERE key=ANY($1::text[])", [provider]))
    .rowCount,
  0
)
assert.equal(
  (
    await pool.query(
      "SELECT 1 FROM dbos.workflow_status WHERE status IN ('ENQUEUED','PENDING')"
    )
  ).rowCount,
  0
)
const ids = [randomUUID(), randomUUID(), randomUUID(), randomUUID()]
const [lead, assignee, reviewer, outsider] = ids
const project = randomUUID(),
  other = randomUUID(),
  scope = randomUUID().slice(0, 8)
const prompts: { model: string; messages: string; tools: boolean }[] = []
const model = createServer(async (req, res) => {
  const body = []
  for await (const b of req) body.push(b)
  const m = JSON.parse(Buffer.concat(body).toString())
  const messages = JSON.stringify(m.messages)
  prompts.push({ model: m.model, messages, tools: !!m.tools?.length })
  if (m.model === "auditor" && messages.includes("unavailable-test")) {
    res.writeHead(503).end()
    return
  }
  const text =
    m.model === "writer"
      ? "Estimate 200"
      : m.model === "auditor"
        ? "Freight 30 missing"
        : "Correct total 230, freight included"
  res.writeHead(200, { "content-type": "application/json" }).end(
    JSON.stringify({
      id: randomUUID(),
      object: "chat.completion",
      created: 1,
      model: m.model,
      choices: [
        {
          index: 0,
          finish_reason: "stop",
          message: { role: "assistant", content: text },
        },
      ],
      usage: { prompt_tokens: 25, completion_tokens: 5, total_tokens: 30 },
    })
  )
})
model.listen(0, "127.0.0.1")
await once(model, "listening")
const addr = model.address()
assert(addr && typeof addr === "object")
const browser = await chromium.launch()
const teamName = "Quotes-" + scope
let launched = false
async function result(id: string) {
  for (let i = 0; i < 200; i++) {
    const {
      rows: [row],
    } = await pool.query(
      "SELECT status,result,error,config_snapshot AS config FROM tasks WHERE id=$1",
      [id]
    )
    if (row.status === "failed") throw new Error(row.error)
    if (row.status === "completed") return row
    await delay(100)
  }
  throw new Error("Team result timed out")
}
try {
  await setSettings([
    { key: provider[0], value: randomUUID() },
    { key: provider[1], value: "http://127.0.0.1:" + addr.port + "/v1" },
  ])
  for (const [i, label] of ["lead", "writer", "auditor", "extra"].entries())
    await pool.query(
      "INSERT INTO agents(id,name,role,model,instructions,glyph,created_at,updated_at) VALUES($1,$2,$3,$4,'personal-only','Q',now(),now())",
      [ids[i], label + scope, label, "custom/" + label]
    )
  await pool.query(
    "INSERT INTO library_entries(id,owner_id,kind,title,body) VALUES($1,$2,'note','Estimate','source-quote-230')",
    [project, owner]
  )
  DBOS.setConfig({
    name: APPLICATION_NAME,
    systemDatabaseUrl: env.DATABASE_URL,
    applicationVersion: APPLICATION_VERSION,
    executorID: "team-suite",
    logLevel: "error",
  })
  await DBOS.launch()
  launched = true
  await DBOS.registerQueue(TASK_QUEUE, {
    partitionConcurrency: 1,
    workerConcurrency: 2,
    minPollingIntervalMs: 100,
  })
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  page.setDefaultTimeout(18000)
  await page.goto(env.APP_URL + "/login")
  await page.locator("input[name=email]").fill("reader@example.test")
  await page.locator("input[type=password]").fill(password)
  await page.getByRole("button", { name: "登录", exact: true }).click()
  await page.waitForURL((u) => u.pathname !== "/login")
  await page.goto(env.APP_URL + "/teams")
  await page.getByLabel("团队名称").fill(teamName)
  await page.getByLabel("主助手", { exact: true }).selectOption(lead)
  for (const id of [assignee, reviewer])
    await page.locator('input[value="' + id + '"]').check()
  await page.getByLabel("共享笔记").fill("freight-v1")
  await page.getByLabel("共享一条资料").selectOption(project)
  await page.getByRole("button", { name: "创建团队" }).click()
  await page.waitForURL((u) => u.pathname === "/teams" && u.searchParams.has("id"))
  const id = new URL(page.url()).searchParams.get("id")!
  const group = (await teams(owner, id))[0]
  assert.deepEqual(
    group.members.map((m) => m.id),
    ids.slice(0, 3)
  )
  assert.deepEqual(await teams("foreign", id), [])
  await page.locator('select[name="agent"]').selectOption(assignee)
  await page.locator('select[name="reviewer"]').selectOption(reviewer)
  const goal = "quote with shipping"
  await page.getByLabel("群聊消息").fill(goal)
  const request = await page.locator('input[name="request"]').inputValue()
  await page.getByRole("button", { name: "发送讨论" }).press("Enter")
  await page.getByText("Correct total 230, freight included", { exact: true }).waitFor()
  const row = (await teamHistory(owner, id))[0]
  const accepted = await result(row.id)
  assert.deepEqual(accepted.config.memories, [])
  assert.equal(accepted.config.instructions, "")
  assert.equal(accepted.config.workstationAccess, undefined)
  assert.equal(row.reports.length, 3)
  assert.equal(new Set(row.reports.map((r) => r.receipt)).size, 3)
  assert.deepEqual(
    prompts.map((m) => m.model),
    ["writer", "auditor", "lead"]
  )
  assert(
    prompts.every(
      (m) =>
        !m.tools &&
        m.messages.includes("source-quote-230") &&
        m.messages.includes("freight-v1") &&
        !m.messages.includes("personal-only")
    )
  )
  assert(prompts[1].messages.includes(row.reports[0].receipt!))
  assert(
    prompts[2].messages.includes(row.reports[1].receipt!) &&
      prompts[2].messages.includes("Freight 30 missing")
  )
  assert.equal(
    (
      await pool.query(
        "SELECT 1 FROM task_model_attempts WHERE task_id=$1 AND status='succeeded'",
        [row.id]
      )
    ).rowCount,
    3
  )
  assert.equal(
    (
      await pool.query(
        "SELECT 1 FROM workstation_control WHERE agent_id=ANY($1::text[])",
        [ids]
      )
    ).rowCount,
    0
  )
  const send = {
    agentId: assignee,
    threadId: id,
    goal,
    clientRequestId: request,
    teamTurn: { mode: "discuss" as const, revision: 1, reviewerId: reviewer },
    budget: {},
    completionContract: { requireHumanReview: false },
  }
  assert.equal((await submitTask(owner, "team", send)).taskId, row.id)
  assert.equal(prompts.length, 3)
  const fresh = { ...send, clientRequestId: randomUUID() }
  await assert.rejects(submitTask(owner, "web", fresh), { status: 400 })
  await assert.rejects(submitTask(owner, "team", { ...fresh, agentId: outsider }), {
    status: 422,
  })
  await assert.rejects(submitTask(owner, "team", { ...fresh, agentId: reviewer }), {
    status: 422,
  })
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  console.log(
    "PASS: authenticated team " +
      id +
      ", DBOS task " +
      row.id +
      ", writer -> auditor -> lead, three receipts and metered calls, no workstation, duplicate and nonmember checks"
  )
  await page.getByRole("link", { name: "查看任务" }).click()
  await page.locator('[data-task-id="' + row.id + '"]').waitFor()
  assert.equal(await page.getByText("查看电脑屏幕").count(), 0)
  await page.getByRole("link", { name: "返回团队讨论" }).click()
  await page.waitForURL((u) => u.searchParams.get("id") === id)
  await page.reload()
  await page.getByText("项目资料 · 第 1 版", { exact: true }).first().click()
  await page.getByLabel("共享笔记").fill("freight-v2")
  await page.getByLabel("共享一条资料").selectOption("")
  await page.getByRole("button", { name: "保存共享资料" }).click()
  await page.getByText("项目资料 · 第 2 版", { exact: true }).waitFor()
  await assert.rejects(submitTask(owner, "team", fresh), { status: 409 })
  const next = {
    ...fresh,
    teamTurn: { ...fresh.teamTurn, revision: 2 },
    goal: "revisit estimate",
    budget: { maxSteps: 1 },
  }
  const limited = await result((await submitTask(owner, "team", next)).taskId)
  assert.equal(limited.result.teamReview, "incomplete")
  assert.equal(limited.result.teamReports[1].status, "unavailable")
  assert.equal(prompts.length, 4)
  assert.match(prompts[3].messages, /Correct total 230/)
  assert.match(prompts[3].messages, /freight-v2/)
  assert.doesNotMatch(prompts[3].messages, /source-quote-230|freight-v1/)
  assert.equal((await result(row.id)).config.team.sharedNote, "freight-v1")
  await saveTeam(owner, {
    id: other,
    name: "Other",
    sharedNote: "other-only",
    agentIds: [lead, assignee, reviewer],
    entryId: null,
  })
  await assert.rejects(submitTask(owner, "team", { ...fresh, threadId: other }), {
    status: 409,
  })
  const isolated = await result(
    (
      await submitTask(owner, "team", {
        ...fresh,
        threadId: other,
        clientRequestId: randomUUID(),
        goal: "unavailable-test",
      })
    ).taskId
  )
  assert.equal(isolated.result.teamReview, "incomplete")
  assert.equal(isolated.result.summary, "Estimate 200")
  assert.equal(isolated.result.teamReports[1].status, "failed")
  assert.equal(prompts.length, 6)
  assert.match(prompts[4].messages, /other-only/)
  assert.doesNotMatch(prompts[4].messages, /freight-v|source-quote|Correct total/)
  await page
    .context()
    .addCookies([{ name: "owndesk-locale", value: "en", url: env.APP_URL }])
  await page.reload()
  await page.getByRole("button", { name: "Discuss", exact: true }).waitFor()
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  console.log(
    "PASS: frozen and updated context, isolated same-roster group, 1-step allowance, reviewer 503 leaves original answer, bilingual 390px"
  )
  // With the queue worker stopped, verify the real web admission and the report
  // handoff separately. This fixture never starts a desktop.
  await DBOS.shutdown()
  launched = false
  await page.locator('select[name="agent"]').selectOption(assignee)
  await page.locator('select[name="reviewer"]').selectOption(reviewer)
  const computer = "desktop-" + scope
  await page.locator('textarea[name="goal"]').fill(computer)
  await page.getByRole("button", { name: "Assign task", exact: true }).click()
  await page.getByText(computer, { exact: true }).waitFor()
  const [work] = await db.select().from(tasks).where(eq(tasks.goal, computer))
  assert.equal(work.status, "queued")
  assert.equal(work.configSnapshot.team?.mode, "work")
  assert.match(work.configSnapshot.instructions, /freight-v2/)
  assert.doesNotMatch(work.configSnapshot.instructions, /freight-v1/)
  const removed = await pool.query(
    "DELETE FROM dbos.workflow_status WHERE workflow_uuid=$1 AND status='ENQUEUED'",
    [work.id + ":1"]
  )
  assert.equal(removed.rowCount, 1)
  await pool.query("UPDATE tasks SET status='running' WHERE id=$1", [work.id])
  try {
    const delivery = {
      summary: "Report ready",
      files: [{ id: "f-1", name: "quote.csv" }],
      verification: { grade: "see_artifacts" },
    }
    const a = await teamRound(work, 1, 5, delivery)
    assert.equal(a.teamReview, "complete")
    assert.match(prompts[6].messages, /quote.csv/)
    assert.match(prompts[6].messages, /see_artifacts/)
    assert.deepEqual(await teamRound(work, 1, 5, delivery), a)
    assert.equal(prompts.length, 8)
    console.log(
      "PASS: team task detail round-trip, work admission, synthetic delivery review with file evidence, replay: no extra model call"
    )
  } finally {
    await pool.query("UPDATE tasks SET status='cancelled' WHERE id=$1", [work.id])
  }
} finally {
  await browser.close()
  await closeDurableClient()
  if (launched) await DBOS.shutdown()
  model.close()
  await setSettings(provider.map((key) => ({ key, value: null })))
  await pool.end()
}
