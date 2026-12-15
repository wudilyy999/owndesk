import assert from "node:assert/strict"
import { chromium } from "playwright"
import { pool } from "@/db"
import { env } from "@/lib/env"
import { briefSchedule, saveBrief } from "@/lib/activity"
assert.equal(new URL(env.DATABASE_URL).pathname, "/library_probe")
assert.equal(new URL(env.APP_URL).hostname, "127.0.0.1")
const password = process.env.LIBRARY_TEST_PASS
assert(password)
const {
  rows: [target],
} = await pool.query(
  `SELECT l.id,l.owner_id,l.title FROM library_entries l JOIN library_mail_watches w ON l.id=w.entry_id WHERE w.completion='quote' AND l.done ORDER BY l.created_at DESC LIMIT 1`
)
assert(target, "Run tests/project-tracking.ts first")
const saved = await briefSchedule(target.owner_id)
const browser = await chromium.launch()
try {
  const page = await browser.newPage()
  await page.goto(env.APP_URL + "/login")
  await page.locator("input[name=email]").fill("reader@example.test")
  await page.locator("input[type=password]").fill(password)
  await page.getByRole("button", { name: "登录", exact: true }).click()
  await page.waitForURL((u) => u.pathname !== "/login")
  await saveBrief(target.owner_id, null)
  await pool.query("UPDATE library_entries SET done=false WHERE id=$1", [target.id])
  page.setDefaultTimeout(15000)
  await page.goto(env.APP_URL + "/activity")
  await page.getByRole("heading", { name: "活动中心" }).waitFor()
  await page.getByText("在对话里接收简报").click()
  await page.locator("input[type=time]").fill("09:15")
  await page.getByRole("button", { name: "启用简报" }).click()
  await page.getByText("已保存简报时间").waitFor()
  await page.reload()
  await page.getByText("每天 09:15 发到对话").waitFor()
  await page.getByText("调整简报时间").click()
  await page.getByRole("button", { name: "停用简报" }).click()
  await page.getByText("已停用简报").waitFor()
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(env.APP_URL + "/activity?all=decide")
  const link = page
    .getByRole("region", { name: "待我决定" })
    .getByRole("link", { name: new RegExp(target.title) })
  await link.waitFor()
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await link.focus()
  await page.keyboard.press("Enter")
  const control = page.getByLabel("跟进完成条件")
  await control.waitFor()
  assert.equal(await control.inputValue(), "quote")
  await control.selectOption("manual")
  await Promise.all([
    page.waitForResponse(
      (r) => r.request().method() === "POST" && r.url().includes("/library")
    ),
    page.getByRole("button", { name: "更新完成条件" }).click(),
  ])
  await page.reload()
  assert.equal(await control.inputValue(), "manual")
  await page
    .context()
    .addCookies([{ name: "owndesk-locale", value: "en", url: env.APP_URL }])
  await page.goto(env.APP_URL + "/activity")
  await page.getByRole("heading", { name: "Activity center", exact: true }).waitFor()
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  console.log(
    "PASS: daily brief schedule persisted and disabled, keyboard follow-up navigation, edited condition, 390px bilingual layout"
  )
} finally {
  await browser.close()
  await saveBrief(target.owner_id, saved)
  await pool.query(
    "UPDATE library_mail_watches SET completion='quote' WHERE entry_id=$1",
    [target.id]
  )
  await pool.query("UPDATE library_entries SET done=true WHERE id=$1", [target.id])
  await pool.end()
}
