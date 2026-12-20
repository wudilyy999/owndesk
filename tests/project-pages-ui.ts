import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { chromium } from "playwright"
import { pool } from "@/db"
import { env } from "@/lib/env"
import { saveEntry, changeEntry } from "@/lib/library"
import { saveRoutine, runRoutineNow } from "@/lib/routines"
import { pageRows, updatePage } from "@/lib/project-pages"
assert.equal(new URL(env.DATABASE_URL).pathname, "/library_probe")
assert.equal(new URL(env.APP_URL).hostname, "127.0.0.1")
const password = process.env.LIBRARY_TEST_PASS
assert(password)
const {
  rows: [{ user_id: owner }],
} = await pool.query("SELECT user_id FROM owners")
const agent = randomUUID(),
  title = "供应商比价 " + randomUUID().slice(0, 8)
const entry = await saveEntry(owner, {
  title: "东港供应商",
  body: "按到手价格比较",
  kind: "followup",
})
const addPrice = (amount: string, seq: number) =>
  pool.query(
    `INSERT INTO library_project_events(entry_id,origin,title,body,at,quote_amount) VALUES($1,$2,'采购','报价：'||$3::text,now()+$4*interval '1 hour',$3)`,
    [entry.id, "https://example.test/quote/" + seq, amount, seq]
  )
const browser = await chromium.launch()
try {
  await pool.query(
    "INSERT INTO agents(id,name,role,glyph,model,created_at,updated_at) VALUES($1,'Testing','Assistant','T','custom/test',now(),now())",
    [agent]
  )
  const plan = await saveRoutine({
    agentId: agent,
    name: title,
    prompt: "汇总已确认的供应商报价",
    enabled: false,
    schedule: { kind: "daily", time: "09:00" },
    timeZone: "Asia/Shanghai",
  })
  const conditional = await saveRoutine({
    agentId: agent,
    name: "Deadline",
    prompt: "Follow up",
    enabled: false,
    schedule: { kind: "daily", time: "09:00" },
    timeZone: "Asia/Shanghai",
    eventTrigger: { kind: "followup_due", entryId: entry.id, time: "09:00" },
  })
  await addPrice("5,000 元", 1)
  await pool.query(
    `INSERT INTO library_project_events(entry_id,origin,title,body,at) SELECT $1,'https://example.test/note/'||n,'其他回复','收到',now()+n*interval '1 hour' FROM generate_series(2,16) n`,
    [entry.id]
  )
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } })
  const page = await context.newPage()
  page.setDefaultTimeout(15000)
  await page.goto(env.APP_URL + "/login")
  await page.locator("input[name=email]").fill("reader@example.test")
  await page.locator("input[type=password]").fill(password)
  await page.getByRole("button", { name: "登录", exact: true }).click()
  await page.waitForURL((u) => u.pathname !== "/login")
  await page.goto(env.APP_URL + "/pages")
  const click = async (name: string) =>
    page.getByRole("button", { name, exact: true }).click()
  await page.getByLabel("页面标题").fill(title)
  await click("新建跟踪页")
  await page.waitForURL((u) => u.searchParams.has("id"))
  const url = page.url(),
    id = new URL(url).searchParams.get("id")!
  await page.getByLabel("选择资料").selectOption(entry.id)
  await click("添加到页面")
  await page.getByText("5,000 元", { exact: true }).first().waitFor()
  assert.deepEqual(await pageRows("someone-else", id), [])
  await assert.rejects(
    updatePage("someone-else", { page: id, action: "delete", revision: 2 })
  )
  await assert.rejects(
    updatePage(owner, {
      page: id,
      action: "edit",
      revision: 2,
      title,
      routine: conditional.id,
    }),
    /不可手动运行/
  )
  assert.equal(
    await page
      .locator('select[name=routine] option[value="' + conditional.id + '"]')
      .count(),
    0
  )
  const other = await page.context().newPage()
  await other.goto(url)
  await other.getByText("编辑标题与批注").click()
  await other.getByLabel("页面批注").fill("旧标签页")
  await page.getByText("编辑标题与批注").click()
  await page.getByLabel("页面批注").fill("运费另计")
  await click("保存批注")
  await page.locator("p", { hasText: "运费另计" }).waitFor()
  await other.getByRole("button", { name: "保存批注" }).click()
  await other.getByText("页面已变化，请刷新后重试").waitFor({ timeout: 10000 })
  await other.close()
  await addPrice("5,200 元", 17)
  await page.reload()
  await page.getByRole("link", { name: "5,200 元", exact: true }).waitFor()
  assert.equal(
    await page.getByRole("link", { name: "5,000 元", exact: true }).getAttribute("href"),
    "https://example.test/quote/1"
  )
  assert.equal(await page.locator("p", { hasText: "运费另计" }).count(), 1)
  assert.equal(page.url(), url)
  await page.getByText("标题与操作按钮").click()
  await page.getByLabel("绑定已保存的例程").selectOption(plan.id)
  await click("保存页面设置")
  const run = page.getByRole("button", { name: "立即运行 " + title })
  await run.waitFor()
  const request = await page.locator("input[name=requestId]").inputValue()
  await run.click()
  await page.getByText("运行已受理，查看计划与历史").waitFor()
  await runRoutineNow(owner, plan.id, request, plan.planVersion)
  const runs = await pool.query("SELECT status FROM routine_runs WHERE routine_id=$1", [
    plan.id,
  ])
  assert.deepEqual(runs.rows, [{ status: "queued" }])
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await page.goto(url)
  await page.getByText("编辑标题与批注").click()
  await click("从页面移除")
  await page.getByText("从上方添加第一条资料").waitFor()
  assert.equal(
    (await pool.query("SELECT 1 FROM library_entries WHERE id=$1", [entry.id])).rowCount,
    1
  )
  console.log(
    "PASS: persistent URL, >12 updates, previous/current quotes with links, pinned note, stale tab and other owner rejected, one queued run, 390px, source preserved"
  )
} finally {
  await browser.close()
  await pool.query("DELETE FROM project_pages WHERE title=$1 AND owner_id=$2", [
    title,
    owner,
  ])
  await pool.query("DELETE FROM agents WHERE id=$1", [agent])
  await changeEntry(owner, entry.id, "delete")
  await pool.end()
}
