// Requires an isolated, migrated team_probe with a synthetic owner and no Worker.
import assert from "node:assert/strict"
import path from "node:path"
import { createServer } from "node:http"
import { once } from "node:events"
import { randomUUID } from "node:crypto"
import { chromium, type Page, type Locator } from "playwright"
import sharp from "sharp"
import { pool } from "@/db"
import { env } from "@/lib/env"
import { setSettings } from "@/lib/config"
import { previousCapture } from "@/lib/capture-tasks"
import { readUpload } from "@/lib/uploads"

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
const sample = createServer((_req, res) =>
  res
    .writeHead(200, { "content-type": "text/html" })
    .end(
      '<!doctype html><body style="margin:0;background:#2020dd"><div id="quote" style="position:absolute;inset:15% 15%;background:#33cc55"></div></body>'
    )
)
sample.listen(0, "127.0.0.1")
await once(sample, "listening")
const addr = sample.address()
assert(addr && typeof addr === "object")
const ext = path.resolve("browser-extension")
const browser = await chromium.launchPersistentContext("", {
  channel: "chromium",
  headless: true,
  viewport: { width: 1000, height: 760 },
  locale: "zh-CN",
  // Chromium enables the extension test protocol only for an isolated browser over a pipe.
  args: [
    "--enable-unsafe-extension-debugging",
    "--disable-extensions-except=" + ext,
    "--load-extension=" + ext,
  ],
})
browser.setDefaultTimeout(14000)
const agent = randomUUID(),
  id = randomUUID()
async function drag(
  page: Page,
  locator: Locator,
  x: number,
  y: number,
  w: number,
  h: number
) {
  await locator.scrollIntoViewIfNeeded()
  const b = await locator.boundingBox()
  assert(b)
  await page.mouse.move(b.x + x * b.width, b.y + y * b.height)
  await page.mouse.down()
  await page.mouse.move(b.x + (x + w) * b.width, b.y + (y + h) * b.height, { steps: 6 })
  await page.mouse.up()
}
try {
  await setSettings([
    { key: provider[0], value: randomUUID() },
    { key: provider[1], value: "http://127.0.0.1:1/v1" },
  ])
  await pool.query(
    "INSERT INTO agents(id,name,role,glyph,model,created_at,updated_at) VALUES($1,'Clip test','Visual','C','custom/clip',now(),now())",
    [agent]
  )
  const sw = browser.serviceWorkers()[0] ?? (await browser.waitForEvent("serviceworker"))
  const extensionId = new URL(sw.url()).hostname
  const source = browser.pages()[0]
  await source.goto(env.APP_URL + "/login")
  await source.locator("input[name=email]").fill("reader@example.test")
  await source.locator("input[type=password]").fill(password)
  await source.getByRole("button", { name: "登录", exact: true }).click()
  await source.waitForURL((u) => u.pathname !== "/login")
  const url = "http://127.0.0.1:" + addr.port + "/sample-quote"
  await source.goto(url + "?private=unused#not-shared")
  await source.bringToFront()
  await source.locator("#quote").waitFor()
  const chrome = await browser.browser()!.newBrowserCDPSession()
  const { targetInfos } = await chrome.send("Target.getTargets", {
    filter: [{ type: "tab" }],
  })
  const target = targetInfos.find((t) => t.url.startsWith(url))
  assert(target, "Fixture tab available")
  const targetId = target.targetId
  const [crop] = await Promise.all([
    browser.waitForEvent("page"),
    chrome.send("Extensions.triggerAction", { id: extensionId, targetId }),
  ])
  await crop.locator("#view").waitFor()
  assert.equal(await crop.locator("#source").innerText(), url)
  await drag(crop, crop.locator("#view"), 0.25, 0.25, 0.5, 0.5)
  await crop.locator("#host").fill(env.APP_URL)
  const tab = browser.waitForEvent("page")
  await crop.locator("#send").click()
  const page = await tab
  const canvas = page.locator("canvas")
  await canvas.waitFor()
  const dimensions = await canvas.evaluate((c: HTMLCanvasElement) => [c.width, c.height])
  assert(
    Math.abs(dimensions[0] - 500) < 3 && Math.abs(dimensions[1] - 380) < 3,
    dimensions.join("x")
  )
  assert(!page.url().includes("#clip"))
  assert(await page.getByText("来源：" + url).isVisible())
  console.log(
    "PASS: Chromium MV3 action, active-tab capture, real crop and handoff " +
      dimensions.join("x") +
      ", query and fragment removed"
  )
  await drag(page, canvas, 0.1, 0.1, 0.3, 0.4)
  await page.getByLabel("标注 1", { exact: true }).fill("change price")
  await drag(page, canvas, 0.6, 0.6, 0.3, 0.3)
  await page.getByLabel("标注 2", { exact: true }).fill("keep footer")
  await page.locator("main select").selectOption(agent)
  await page.getByLabel("交办要求").fill("quote-" + id)
  const save = async (button: string) => {
    const [response] = await Promise.all([
      page.waitForResponse(
        (r) => r.url().endsWith("/api/tasks") && r.request().method() === "POST"
      ),
      page.getByRole("button", { name: button, exact: true }).click(),
    ])
    const result = await response.json()
    assert.equal(response.status(), 202, JSON.stringify(result))
    await page.waitForURL((u) => u.searchParams.get("task") === result.taskId)
    return previousCapture(owner, result.taskId)
  }
  const first = await save("按标注交办")
  await page.getByRole("link", { name: "查看标注与比对" }).click()
  await canvas.waitFor()
  assert.equal(first.capture.source, url)
  assert.equal(first.capture.marks[1].label, "keep footer")
  const original = await readUpload(owner, first.original),
    marked = await readUpload(owner, first.marked)
  const color = await sharp(original.bytes).stats()
  assert(
    color.channels[1].min > 190 &&
      color.channels[0].max < 65 &&
      color.channels[2].max < 105
  )
  assert((await sharp(marked.bytes).stats()).channels[0].max > 205)
  const {
    rows: [task],
  } = await pool.query(
    "SELECT t.config_snapshot AS config,t.request_payload AS payload FROM tasks t JOIN dbos.workflow_status w ON w.workflow_uuid=t.id||':1' WHERE t.id=$1 AND w.status='ENQUEUED'",
    [first.id]
  )
  assert.deepEqual(
    task.config.attachments.map((f: { id: string }) => f.id),
    [first.original, first.marked]
  )
  assert.match(task.config.instructions, /change price/)
  assert.doesNotMatch(JSON.stringify(task.config), /not-shared|private=unused/)
  await assert.rejects(previousCapture("foreign", first.id), { status: 404 })
  const replay = await page.request.post(env.APP_URL + "/api/tasks", {
    headers: { origin: env.APP_URL },
    data: {
      ...task.payload,
      clientRequestId: (
        await pool.query("SELECT request_key FROM tasks WHERE id=$1", [first.id])
      ).rows[0].request_key,
    },
  })
  assert.equal((await replay.json()).taskId, first.id)
  console.log(
    "PASS: task " +
      first.id +
      " DBOS admission, only green pixels in unmarked crop, visible overlays, private source stripped, replay reused"
  )
  const altered = await page.request.post(env.APP_URL + "/api/tasks", {
    headers: { origin: env.APP_URL },
    data: {
      ...task.payload,
      clientRequestId: randomUUID(),
      capture: { ...first.capture, source: url + "/wrong", previous: first.id },
    },
  })
  assert.equal(altered.status(), 409)
  const comparison = page.locator('input[type="file"]')
  const upload = async (buffer: Buffer) =>
    comparison.setInputFiles({ name: "new.png", mimeType: "image/png", buffer })
  await upload(await sharp(original.bytes).resize(40, 30).png().toBuffer())
  await page.getByText("请使用与原图相同尺寸的对照图").waitFor()
  const m = first.capture.marks[0]
  const patch = await sharp({
    create: { width: m.w, height: m.h, channels: 3, background: "red" },
  })
    .png()
    .toBuffer()
  await upload(
    await sharp(original.bytes)
      .composite([{ input: patch, left: m.x, top: m.y }])
      .png()
      .toBuffer()
  )
  await page.getByText("框 1 内像素变化约 100%").waitFor()
  await page.getByText("框 2 内像素变化约 0%").waitFor()
  await page.getByRole("button", { name: "切回原图" }).click()
  await page.getByRole("button", { name: "切到对照图" }).waitFor()
  await page.getByLabel("标注 1", { exact: true }).fill("new note")
  const second = await save("按新标注交办")
  assert.equal(second.capture.previous, first.id)
  assert.equal(second.original, first.original)
  assert.notEqual(second.marked, first.marked)
  assert.equal(
    (await previousCapture(owner, first.id)).capture.marks[0].label,
    "change price"
  )
  assert.equal(second.capture.marks[0].label, "new note")
  await browser.addCookies([{ name: "owndesk-locale", value: "en", url: env.APP_URL }])
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(env.APP_URL + "/capture?task=" + second.id)
  await canvas.waitFor()
  await page.getByRole("link", { name: "Previous annotations" }).click()
  await page.getByLabel("Annotation 1", { exact: true }).waitFor()
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  console.log(
    "PASS: comparison rejected wrong dimensions, 100% vs 0%, new revision " +
      second.id +
      ", same original, previous marks and English narrow screen"
  )
} finally {
  await setSettings(provider.map((key) => ({ key, value: null })))
  await pool.query(
    "DELETE FROM dbos.workflow_status WHERE status='ENQUEUED' AND workflow_uuid IN (SELECT id||':1' FROM tasks WHERE agent_id=$1)",
    [agent]
  )
  await pool.query(
    "UPDATE tasks SET status='cancelled' WHERE status='queued' AND agent_id=$1",
    [agent]
  )
  sample.close()
  await browser.close()
  await pool.end()
}
