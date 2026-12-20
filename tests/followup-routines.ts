// Empty, migrated library_probe with the synthetic web owner and no other Worker.
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { chromium } from "playwright"
import { pool } from "@/db"
import { env } from "@/lib/env"
import { setSettings } from "@/lib/config"
import { closeDurableClient } from "@/lib/durable"
import { changeEntry, saveEntry } from "@/lib/library"
import { saveRoutine, runRoutineNow, setRoutineEnabled } from "@/lib/routines"
import { stageFollowupRoutines } from "@/lib/routine-events"
import { activityFor } from "@/lib/activity"
import { dispatchRoutines } from "@/worker/routines"
import { discoverConnection, saveConnection } from "@/lib/connections"
import { encryptSecret } from "@/lib/secrets"
import { startWatch, pollWatches, changeWatchCompletion } from "@/lib/project-tracking"
assert.equal(new URL(env.DATABASE_URL).pathname, "/library_probe")
assert.equal(new URL(env.APP_URL).hostname, "127.0.0.1")
const password = process.env.LIBRARY_TEST_PASS
assert(password)
const keys = ["provider.custom.apiKey", "provider.custom.baseUrl"] as const
assert.equal(
  (await pool.query("SELECT 1 FROM settings WHERE key=ANY($1::text[])", [keys])).rowCount,
  0
)
assert.equal(
  (await pool.query("SELECT 1 FROM routines WHERE enabled AND deleted_at IS NULL"))
    .rowCount,
  0
)
assert.equal(
  (await pool.query("SELECT 1 FROM routine_runs WHERE status IN ('queued','running')"))
    .rowCount,
  0
)
assert.equal((await pool.query("SELECT 1 FROM library_mail_watches")).rowCount, 0)
const owner = (await pool.query("SELECT user_id FROM owners")).rows[0].user_id as string
const agent = randomUUID(),
  thread = randomUUID(),
  title = "Quote-" + thread.slice(0, 8)
const browser = await chromium.launch(),
  original = globalThis.fetch
const entries: string[] = []
let connection: string | undefined
const plan = (entryId: string) => ({
  name: title,
  prompt: "Draft one follow-up",
  agentId: agent,
  schedule: { kind: "daily" as const, time: "09:00" },
  timeZone: "Asia/Shanghai",
  eventTrigger: { kind: "followup_due" as const, entryId, time: "09:00" },
})
try {
  await setSettings([
    { key: keys[0], value: randomUUID() },
    { key: keys[1], value: "http://127.0.0.1:1/v1" },
  ])
  await pool.query(
    "INSERT INTO agents(id,name,role,glyph,model,created_at,updated_at) VALUES($1,'Deadline test','Assistant','T','custom/test',now(),now())",
    [agent]
  )
  const base = { kind: "followup", title, body: "Initial note", dueDate: "2036-06-20" }
  const { id } = await saveEntry(owner, base)
  entries.push(id)
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  page.setDefaultTimeout(20000)
  await page.goto(env.APP_URL + "/login")
  await page.locator("input[name=email]").fill("reader@example.test")
  await page.locator("input[type=password]").fill(password)
  await page.getByRole("button", { name: "登录", exact: true }).click()
  await page.waitForURL((u) => u.pathname !== "/login")
  await page.goto(env.APP_URL + "/library?entry=" + id)
  await page.getByRole("link", { name: "设置到期自动跟进" }).press("Enter")
  await page.getByRole("heading", { name: "新建计划" }).waitFor()
  assert.equal(await page.getByLabel("跟进事项", { exact: true }).inputValue(), id)
  await page.getByLabel("执行助手").selectOption(agent)
  await page.getByLabel("每次要做的工作").fill("Draft one follow-up")
  await page.getByRole("button", { name: "创建计划" }).click()
  await page.getByText("已保存，下次运行时生效。").waitFor()
  await page.reload()
  await page
    .getByRole("article")
    .filter({ hasText: title })
    .getByRole("link", { name: title })
    .waitFor()
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  const r = (
    await pool.query("SELECT id,plan_version FROM routines WHERE agent_id=$1", [agent])
  ).rows[0]
  await assert.rejects(saveRoutine(plan(id)), { status: 409 })
  await assert.rejects(runRoutineNow(owner, r.id, randomUUID(), r.plan_version), {
    status: 409,
  })
  const at = new Date("2036-06-20T01:00:00Z")
  assert.equal(await stageFollowupRoutines(new Date(+at - 1)), 0)
  const before = await activityFor(owner, at)
  assert.deepEqual(
    before.watch.filter((item) => item.title === title).map((item) => item.advice),
    ["到期仍未完成时自动交办"]
  )
  assert(!before.decide.some((item) => item.title === title))
  const paused = await setRoutineEnabled(r.id, r.plan_version, false)
  assert.equal(await stageFollowupRoutines(at), 0)
  const resumed = await setRoutineEnabled(r.id, paused.planVersion, true)
  const ticks = await Promise.all([stageFollowupRoutines(at), stageFollowupRoutines(at)])
  assert.equal(ticks[0] + ticks[1], 1)
  assert.equal(
    (await activityFor(owner, at)).watch.find((item) => item.title === title)?.advice,
    "已交办跟进，正在处理"
  )
  await page.goto(env.APP_URL + "/library?entry=" + id)
  assert.equal(
    await page.getByRole("link", { name: "查看自动跟进计划" }).getAttribute("href"),
    "/routines#routine-" + r.id
  )
  await saveEntry(owner, { ...base, body: "Changed after acceptance" }, id)
  const edited = await saveRoutine(
    { ...plan(id), prompt: "Changed plan" },
    r.id,
    resumed.planVersion
  )
  assert.equal(await stageFollowupRoutines(at), 0)
  await dispatchRoutines()
  const getRuns = () =>
    pool.query(
      "SELECT rr.id,rr.status,rr.snapshot,t.id AS task_id,t.goal,w.workflow_uuid FROM routine_runs rr LEFT JOIN tasks t ON t.id=rr.task_id LEFT JOIN dbos.workflow_status w ON w.workflow_uuid=t.id||':1' WHERE rr.routine_id=$1",
      [r.id]
    )
  const first = await getRuns()
  assert.equal(first.rowCount, 1)
  const task = first.rows[0]
  assert.equal(task.status, "running", JSON.stringify([task.status, task.task_id]))
  assert.equal(task.workflow_uuid, task.task_id + ":1")
  assert.match(task.goal, /Draft one follow-up/)
  assert.match(task.goal, /Initial note/)
  assert.equal(task.snapshot.eventData.source, "/library?entry=" + id)
  await pool.query(
    "UPDATE routine_runs SET status='queued',task_id=NULL,thread_id=NULL WHERE id=$1",
    [task.id]
  )
  await dispatchRoutines()
  assert.equal((await getRuns()).rows[0].task_id, task.task_id)
  assert.equal(
    (await pool.query("SELECT 1 FROM tasks WHERE agent_id=$1", [agent])).rowCount,
    1
  )
  await saveEntry(owner, { ...base, dueDate: "2036-06-21" }, id)
  assert.equal(await stageFollowupRoutines(at), 0)
  await changeEntry(owner, id, "complete")
  assert.equal(await stageFollowupRoutines(new Date(+at + 86400000)), 0)
  await changeEntry(owner, id, "reopen")
  assert.equal(await stageFollowupRoutines(new Date(+at + 86400000)), 1)
  await setRoutineEnabled(r.id, edited.planVersion, false)
  console.log(
    "PASS: deadline, pause, concurrency, frozen inputs, date change and completed entry; DBOS replay has one task " +
      task.task_id
  )

  await page
    .context()
    .addCookies([{ name: "owndesk-locale", value: "en", url: env.APP_URL }])
  await page.goto(env.APP_URL + "/routines?followup=" + id)
  await page.getByLabel("Follow-up", { exact: true }).waitFor()
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  assert.equal(
    await page.locator('a[href="/tasks?task=' + task.task_id + '"]').count(),
    1
  )
  assert.equal(
    await page
      .getByRole("link", { name: "Automatic follow-up", exact: true })
      .first()
      .getAttribute("href"),
    "/library?entry=" + id
  )
  console.log(
    "PASS: keyboard library link, saved schedule and task history at 390px in both languages"
  )
  const conn = await saveConnection(owner, {
    name: title,
    enabled: true,
    config: { kind: "google", clientId: "demo", clientSecret: "demo" },
  })
  connection = conn.id
  await discoverConnection(owner, connection)
  await pool.query("UPDATE app_connections SET tokens_cipher=$2 WHERE id=$1", [
    connection,
    encryptSecret(
      JSON.stringify({ access_token: "fixture", expiresAt: Date.now() + 3600000 }),
      "connection:" + env.INSTALL_ID + ":" + connection + ":tokens"
    ),
  ])
  const messages = (id: string, text: string, when: number) => ({
    id,
    threadId: thread,
    labelIds: ["INBOX"],
    internalDate: String(when),
    payload: {
      parts: [
        {
          mimeType: "text/plain",
          body: { data: Buffer.from(text).toString("base64url") },
        },
      ],
    },
  })
  const initial = [messages("old", "Original", Date.now() - 10000)]
  let offline = false
  globalThis.fetch = async (u) => {
    const url = new URL(String(u))
    assert.equal(url.hostname, "gmail.googleapis.com")
    const t = url.pathname.split("/").at(-1)!
    if (offline) return new Response(null, { status: 503 })
    return Response.json({ id: t, messages: initial.map((m) => ({ ...m, threadId: t })) })
  }
  const track = async (topic: string) => {
    const entry = await startWatch(owner, {
      title,
      connection,
      thread: topic,
      due: "2020-01-01",
      agent: null,
      completion: "quote",
    })
    entries.push(entry)
    return { entry, routine: await saveRoutine(plan(entry)) }
  }
  const firstWatch = await track(thread)
  const refresh = async () => {
    await pool.query(
      "UPDATE library_mail_watches SET next_check=now()-interval '1 second' WHERE connection_id=$1",
      [connection]
    )
    await pollWatches(new Date(Date.now() + 1000))
  }
  assert.equal(await stageFollowupRoutines(), 0)
  offline = true
  await refresh()
  assert.equal(await stageFollowupRoutines(), 0)
  offline = false
  initial.push(messages("reply", "I'll reply tomorrow.", Date.now() + 3000))
  await refresh()
  await pool.query("UPDATE app_connections SET enabled=false WHERE id=$1", [connection])
  assert.equal(await stageFollowupRoutines(), 0)
  await pool.query("UPDATE app_connections SET enabled=true WHERE id=$1", [connection])
  await changeWatchCompletion(owner, firstWatch.entry, "manual")
  assert.equal(await stageFollowupRoutines(), 0)
  await page.reload()
  await page
    .getByText("The completion condition changed. Review and save the plan again.")
    .waitFor()
  await changeWatchCompletion(owner, firstWatch.entry, "quote")
  await refresh()
  assert.equal(await stageFollowupRoutines(), 1)
  const frozen = (
    await pool.query("SELECT snapshot FROM routine_runs WHERE routine_id=$1", [
      firstWatch.routine.id,
    ])
  ).rows[0].snapshot
  assert.equal(frozen.eventData.condition, "quote")
  assert.equal(frozen.eventData.entryId, firstWatch.entry)
  const other = await track(randomUUID())
  initial.push(messages("offer", "报价：8 万", Date.now() + 5000))
  await refresh()
  assert.equal(
    (await pool.query("SELECT done FROM library_entries WHERE id=$1", [other.entry]))
      .rows[0].done,
    true
  )
  assert.equal(await stageFollowupRoutines(), 0)
  assert.equal(
    (
      await pool.query("SELECT 1 FROM routine_runs WHERE routine_id=$1", [
        other.routine.id,
      ])
    ).rowCount,
    0
  )
  const orphan = await track(randomUUID())
  await pool.query("DELETE FROM app_connections WHERE id=$1", [connection])
  assert.equal(await stageFollowupRoutines(), 0)
  assert.equal(
    (
      await pool.query("SELECT 1 FROM routine_runs WHERE routine_id=$1", [
        orphan.routine.id,
      ])
    ).rowCount,
    0
  )
  console.log(
    "PASS: controlled Gmail failed sync, disabled connection, changed condition and deleted mailbox held; vague reply queued once; actual quote ended follow-up before dispatch"
  )
} finally {
  await browser.close()
  globalThis.fetch = original
  await closeDurableClient()
  await setSettings(keys.map((key) => ({ key, value: null })))
  await pool.query("DELETE FROM routines WHERE agent_id=$1", [agent])
  await pool.query(
    "DELETE FROM dbos.workflow_status WHERE workflow_uuid IN (SELECT id||':1' FROM tasks WHERE agent_id=$1)",
    [agent]
  )
  await pool.query("DELETE FROM tasks WHERE agent_id=$1", [agent])
  await pool.query("DELETE FROM threads WHERE agent_id=$1", [agent])
  await pool.query("DELETE FROM agents WHERE id=$1", [agent])
  await pool.query("DELETE FROM library_entries WHERE id=ANY($1::text[])", [entries])
  if (connection)
    await pool.query("DELETE FROM app_connections WHERE id=$1", [connection])
  await pool.end()
}
