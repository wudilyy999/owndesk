// Browser speech events and model responses are controlled. Chat, SSE, storage,
// task admission, mobile supplement and its receipt use the application.
import { createServer } from "node:http"
import { once } from "node:events"
import { randomUUID } from "node:crypto"
import assert from "node:assert/strict"
import { chromium } from "playwright"
import { pool } from "@/db"
import { env } from "@/lib/env"
import { setSettings } from "@/lib/config"
import { submitTask } from "@/lib/tasks"
import { closeDurableClient } from "@/lib/durable"

assert.equal(new URL(env.DATABASE_URL).pathname, "/team_probe")
assert.equal(new URL(env.APP_URL).hostname, "127.0.0.1")
const password = process.env.LIBRARY_TEST_PASS
assert(password)
const {
  rows: [{ user_id: owner }],
} = await pool.query("SELECT user_id FROM owners")
const keys = [
  "provider.custom.apiKey",
  "provider.custom.baseUrl",
  "model.default",
] as const
assert.equal(
  (await pool.query("SELECT key FROM settings WHERE key=ANY($1::text[])", [keys]))
    .rowCount,
  0
)
const label = randomUUID().slice(0, 8)
let count = 0
const server = createServer(async (req, res) => {
  const bytes = []
  for await (const b of req) bytes.push(b)
  const request = JSON.parse(Buffer.concat(bytes).toString())
  const base = { id: randomUUID(), model: request.model, created: 1 },
    usage = { prompt_tokens: 55, completion_tokens: 9, total_tokens: 64 }
  if (request.stream) {
    count++
    const item = { ...base, object: "chat.completion.chunk" }
    res.writeHead(200, { "content-type": "text/event-stream" }).end(
      [
        {
          ...item,
          choices: [
            {
              index: 0,
              delta: { role: "assistant", content: "Reply " + count + " to " + label },
              finish_reason: null,
            },
          ],
        },
        { ...item, usage, choices: [{ index: 0, delta: {}, finish_reason: "stop" }] },
      ]
        .map((v) => "data: " + JSON.stringify(v) + "\n\n")
        .join("") + "data: [DONE]\n\n"
    )
  } else
    res.writeHead(200, { "content-type": "application/json" }).end(
      JSON.stringify({
        ...base,
        object: "chat.completion",
        usage,
        choices: [
          {
            index: 0,
            message: { role: "assistant", content: "{}" },
            finish_reason: "stop",
          },
        ],
      })
    )
})
server.listen(0, "127.0.0.1")
await once(server, "listening")
const addr = server.address()
assert(addr && typeof addr === "object")
const browser = await chromium.launch()
let taskId: string | undefined
try {
  await setSettings([
    { key: keys[0], value: randomUUID() },
    { key: keys[1], value: "http://127.0.0.1:" + addr.port + "/v1" },
    { key: keys[2], value: "custom/voice-test" },
  ])
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  })
  page.setDefaultTimeout(14000)
  await page.addInitScript({ path: "tests/voice-browser.js" })
  await page.goto(env.APP_URL + "/login")
  await page.locator("input[name=email]").fill("reader@example.test")
  await page.locator("input[type=password]").fill(password)
  await page.getByRole("button", { name: "登录", exact: true }).click()
  await page.waitForURL((u) => u.pathname === "/")
  const say = (text: string, final = true) =>
    page.evaluate(
      (detail) => window.dispatchEvent(new CustomEvent("words", { detail })),
      { text, final }
    )
  await page.getByRole("button", { name: "语音对话" }).tap()
  await page.locator('html[data-started="1"]').waitFor({ timeout: 3500 })
  await say("preliminary", false)
  await page.getByText(/正在听，说完自动发送.*preliminary/).waitFor()
  assert.equal(count, 0)
  await say("one-" + label)
  await page.getByRole("button", { name: "打断朗读" }).waitFor()
  assert.equal(
    await page.locator("html").getAttribute("data-spoken"),
    "Reply 1 to " + label
  )
  await page.getByRole("button", { name: "打断朗读" }).tap()
  await page.locator('html[data-started="2"]').waitFor()
  await say("two-" + label)
  await page.getByRole("button", { name: "打断朗读" }).waitFor()
  await page.evaluate(() => window.dispatchEvent(new Event("stale")))
  assert.equal(await page.locator("html").getAttribute("data-started"), "2")
  await page.evaluate(() => window.dispatchEvent(new Event("finish")))
  await page.locator('html[data-started="3"]').waitFor()
  await page.getByRole("button", { name: "结束语音" }).tap()
  await say("late-" + label)
  assert.equal(await page.locator("html").getAttribute("data-aborted"), "1")
  assert.equal(count, 2)
  assert.equal(
    (
      await pool.query(
        "SELECT 1 FROM companion_messages WHERE role='user' AND content LIKE $1",
        ["%-" + label]
      )
    ).rowCount,
    2
  )
  console.log(
    "PASS: interim speech held, two real SSE chat turns, interrupt and resume, ignored duplicates and late playback, microphone stopped"
  )
  const {
    rows: [{ id: agentId }],
  } = await pool.query("SELECT id FROM agents ORDER BY created_at LIMIT 1")
  const goal = "Mobile-" + label
  taskId = (
    await submitTask(owner, "web", {
      agentId,
      goal,
      clientRequestId: randomUUID(),
      completionContract: { requireHumanReview: false },
      budget: {},
    })
  ).taskId
  await page.goto(env.APP_URL + "/activity")
  const item = page
    .locator("div")
    .filter({ has: page.getByText(goal, { exact: true }) })
    .filter({ has: page.locator("details") })
    .last()
  await item.locator("summary").first().tap()
  await item.locator("textarea").fill("keep original files")
  await item.getByRole("button", { name: "补充当前任务" }).tap()
  await item.getByText(/你的补充：keep original files/).waitFor()
  assert.equal(
    (
      await pool.query(
        "SELECT 1 FROM task_events WHERE type='owner_supplement' AND task_id=$1",
        [taskId]
      )
    ).rowCount,
    1
  )
  assert.equal(
    (await pool.query("SELECT 1 FROM tasks WHERE goal=$1", [goal])).rowCount,
    1
  )
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  console.log(
    "PASS: mobile task " +
      taskId +
      ", single owner supplement and original task retained at 390px"
  )
} finally {
  await browser.close()
  if (taskId) {
    await pool.query(
      "DELETE FROM dbos.workflow_status WHERE workflow_uuid=$1 AND status='ENQUEUED'",
      [taskId + ":1"]
    )
    await pool.query(
      "UPDATE tasks SET status='cancelled' WHERE id=$1 AND status='queued'",
      [taskId]
    )
  }
  await setSettings(keys.map((key) => ({ key, value: null })))
  await closeDurableClient()
  server.close()
  await pool.end()
}
