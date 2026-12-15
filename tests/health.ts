import { randomUUID } from "node:crypto"
import assert from "node:assert/strict"
import { chromium } from "playwright"
import { pool } from "@/db"
import { env } from "@/lib/env"
import { setSettings } from "@/lib/config"
import { importHealth } from "@/lib/health-data"
import { readHealth, replaceHealth } from "@/lib/health"
assert.equal(new URL(env.DATABASE_URL).pathname, "/team_probe")
assert.equal(new URL(env.APP_URL).hostname, "127.0.0.1")
const password = process.env.LIBRARY_TEST_PASS
assert(password)
const {
  rows: [{ user_id: owner }],
} = await pool.query("SELECT user_id FROM owners")
assert.equal(await readHealth(owner), null)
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
const xml =
  "<HealthData>" +
  ["Watch", "Phone"]
    .map(
      (device, i) =>
        '<Record type="HKQuantityTypeIdentifierStepCount" sourceName="' +
        device +
        '" unit="count" value="' +
        (1100 + i) +
        '" startDate="2026-10-02 10:00:00 +0800" endDate="2026-10-02 10:02:00 +0800"/>'
    )
    .join("") +
  '<Record type="HKCategoryTypeIdentifierSleepAnalysis" sourceName="Watch" value="HKCategoryValueSleepAnalysisAsleepCore" startDate="2026-10-01 23:00:00 +0800" endDate="2026-10-02 03:30:00 +0800"/><Record type="HKCategoryTypeIdentifierSleepAnalysis" sourceName="Watch" value="HKCategoryValueSleepAnalysisAsleep" startDate="2026-10-02 03:00:00 +0800" endDate="2026-10-02 06:00:00 +0800"/></HealthData>'
const data = await importHealth(new File([xml], "export.xml"))
assert.deepEqual(
  data.map((v) => v.days[0]),
  [
    { date: "2026-10-02", steps: 1100, sleepMinutes: 420 },
    { date: "2026-10-02", steps: 1101 },
  ]
)
await assert.rejects(
  importHealth(new File(["date,steps\n2026-10-02,12\n2026-10-02,34"], "double.csv"))
)
const browser = await chromium.launch(),
  goal = "Step trend " + randomUUID()
try {
  await setSettings([
    { key: keys[0], value: randomUUID() },
    { key: keys[1], value: "http://127.0.0.1:1/v1" },
    { key: keys[2], value: "custom/health" },
  ])
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  page.setDefaultTimeout(14000)
  await page.goto(env.APP_URL + "/login")
  await page.locator("input[name=email]").fill("reader@example.test")
  await page.locator("input[type=password]").fill(password)
  await page.getByRole("button", { name: "登录", exact: true }).click()
  await page.waitForURL((u) => u.pathname !== "/login")
  await page.goto(env.APP_URL + "/health")
  const picker = page.locator("main input[type=file]")
  await picker.setInputFiles({
    name: "export.xml",
    mimeType: "application/xml",
    buffer: Buffer.from(xml),
  })
  await page.getByText("420", { exact: true }).waitFor()
  assert.equal(await readHealth(owner), null)
  await page.getByRole("button", { name: "放弃导入" }).click()
  await picker.setInputFiles({
    name: "health.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      "date,steps,sleepMinutes,weightKg\n2026-10-02,1203,410,72.1\n2026-10-03,7865,393,71.2"
    ),
  })
  await page.getByLabel("体重（千克）").uncheck()
  await page.getByRole("button", { name: "加密保存所选数据" }).click()
  await page.getByText("已更新健康记录").waitFor()
  const old = await readHealth(owner)
  assert(old)
  assert.equal(old.days.length, 2)
  assert(!JSON.stringify(old.days).includes("weightKg"))
  assert.equal(await readHealth("foreign"), null)
  const {
    rows: [{ cipher }],
  } = await pool.query("SELECT cipher FROM health_snapshots WHERE owner_id=$1", [owner])
  assert(!cipher.includes("2026-10-02") && !cipher.includes("sleepMinutes"))
  await page.getByLabel("睡眠分钟").uncheck()
  await page.getByLabel("起始日期").fill("2026-10-03")
  await page.getByLabel("分析要求").fill(goal)
  await page.getByRole("button", { name: "仅交办所选数据" }).click()
  await page.waitForURL((u) => u.pathname === "/tasks" && u.searchParams.has("task"))
  const task = new URL(page.url()).searchParams.get("task")!
  const {
    rows: [snapshot],
  } = await pool.query("SELECT goal FROM tasks WHERE id=$1 AND owner_id=$2", [
    task,
    owner,
  ])
  assert.match(snapshot.goal, /7865/)
  assert.doesNotMatch(snapshot.goal, /sleepMinutes|weightKg|1203|2026-10-02/)
  await page
    .context()
    .addCookies([{ name: "owndesk-locale", value: "en", url: env.APP_URL }])
  await page.goto(env.APP_URL + "/health")
  await page.getByText("Saved daily summaries").waitFor()
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await page.getByLabel(/Clear stored summaries/).check()
  await page.getByRole("button", { name: "Clear health records" }).click()
  await page.getByText("Health records cleared").waitFor()
  assert.equal(await readHealth(owner), null)
  await assert.rejects(replaceHealth(owner, old.revision, old.days), { status: 409 })
  console.log(
    "PASS: Apple XML devices separate, 420 min across midnight without overlap; encrypted 2-day preview, scoped 1-day steps only in task " +
      task +
      ", clear and stale write rejected; bilingual 390px"
  )
} finally {
  await browser.close()
  await pool.query(
    "DELETE FROM dbos.workflow_status WHERE status='ENQUEUED' AND workflow_uuid IN (SELECT id||':1' FROM tasks WHERE goal LIKE $1)",
    [goal + "%"]
  )
  await pool.query("DELETE FROM tasks WHERE goal LIKE $1", [goal + "%"])
  await pool.query("DELETE FROM health_snapshots WHERE owner_id=$1", [owner])
  await setSettings(keys.map((key) => ({ key, value: null })))
  await pool.end()
}
