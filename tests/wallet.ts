import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { chromium } from "playwright"
import { pool } from "@/db"
import { env } from "@/lib/env"
import { wallet, reviewWallet } from "@/lib/wallet"
assert.equal(new URL(env.DATABASE_URL).pathname, "/team_probe")
assert.equal(new URL(env.APP_URL).hostname, "127.0.0.1")
const password = process.env.LIBRARY_TEST_PASS
assert(password)
const {
  rows: [{ user_id: owner }],
} = await pool.query("SELECT user_id FROM owners")
const {
  rows: [{ id: agent }],
} = await pool.query("SELECT id FROM agents ORDER BY created_at LIMIT 1")
const task = randomUUID(),
  browser = await chromium.launch()
try {
  await pool.query(
    "INSERT INTO tasks(id,owner_id,agent_id,source,request_key,request_payload,goal,status,completion_contract,config_snapshot,budget,created_at,updated_at) VALUES($1,$2,$3,'web',$1,'{}','Synthetic receipt','completed','{}','{}','{}',now(),now())",
    [task, owner, agent]
  )
  const requests = [randomUUID(), randomUUID(), randomUUID()]
  for (const [i, request] of requests.entries()) {
    const payload = {
      purpose: "payment_submit",
      merchant: "Shop-" + i,
      amount: "USD 0.10",
      origin: "https://example.test",
      method: { hint: "Example only" },
    }
    await pool.query(
      "INSERT INTO task_requests(id,task_id,agent_id,segment_no,kind,payload,status,decision,created_at) VALUES($1,$2,$3,1,'approval',$4,'resolved','approve',now())",
      [request, task, agent, payload]
    )
    await pool.query(
      "INSERT INTO task_actions(task_id,segment_no,action_no,dispatch_id,epoch,boot_id,kind,input,effect_class,status,created_at) VALUES($1,1,$2,$3,1,$4,'payment_submit',$5,'ambiguous',$6,now())",
      [
        task,
        i + 1,
        randomUUID(),
        randomUUID(),
        { submissionRequestId: request },
        i === 2 ? "unknown" : "succeeded",
      ]
    )
  }
  await pool.query(
    "INSERT INTO task_actions(task_id,segment_no,action_no,dispatch_id,epoch,boot_id,kind,input,effect_class,status,receipt,created_at) VALUES($1,1,4,$2,1,$3,'payment_result','{}','read','succeeded',$4,now())",
    [
      task,
      randomUUID(),
      randomUUID(),
      {
        output: {
          submissionRequestId: requests[0],
          verification: "page_text_only",
          evidence: { status: { text: "Confirmed" }, receipt: { text: "Order-01" } },
        },
      },
    ]
  )
  assert.equal((await wallet(owner)).totals.length, 0)
  assert.equal((await wallet("someone else")).rows.length, 0)
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  page.setDefaultTimeout(15000)
  await page.goto(env.APP_URL + "/login")
  await page.locator("input[name=email]").fill("reader@example.test")
  await page.locator("input[type=password]").fill(password)
  await page.getByRole("button", { name: "登录", exact: true }).click()
  await page.waitForURL((u) => u.pathname !== "/login")
  await page.goto(env.APP_URL + "/wallet")
  await page.getByText(/订单号：Order-01/).waitFor()
  await page.getByText(/提交结果未知/).waitFor()
  const entry = page.locator("article").filter({ hasText: "Shop-0" })
  await entry.getByText("核对或更正账单").click()
  await entry.getByLabel("币种").fill("usd")
  await entry.getByLabel("实付金额").fill("0.10")
  await entry.getByRole("button", { name: "已核对扣款" }).click()
  await page.getByText("对账结果已保存").waitFor()
  const update = {
    submission: requests[1],
    revision: 0,
    outcome: "paid",
    currency: "USD",
    amount: "0.20",
  }
  await assert.rejects(reviewWallet("foreign", update), { status: 409 })
  const same = await Promise.allSettled([
    reviewWallet(owner, update),
    reviewWallet(owner, update),
  ])
  assert.equal(same.filter((i) => i.status === "fulfilled").length, 1)
  assert(same.some((i) => i.status === "rejected" && i.reason.status === 409))
  await reviewWallet(owner, {
    ...update,
    submission: requests[2],
    currency: "EUR",
    amount: "0.0125",
  })
  const { totals } = await wallet(owner)
  assert.deepEqual(
    totals.sort((a, b) => a.currency.localeCompare(b.currency)),
    [
      { currency: "EUR", amount: "0.0125" },
      { currency: "USD", amount: "0.30" },
    ]
  )
  await page.reload()
  await entry.getByText("核对或更正账单").click()
  await entry.getByRole("button", { name: "撤销对账" }).click()
  await entry.getByText("对账历史（2）").waitFor()
  await reviewWallet(owner, { ...update, revision: 1, outcome: "refunded" })
  assert.deepEqual((await wallet(owner)).totals, [{ currency: "EUR", amount: "0.0125" }])
  assert.equal(
    (await pool.query("SELECT 1 FROM task_actions WHERE task_id=$1", [task])).rowCount,
    4
  )
  await page
    .context()
    .addCookies([{ name: "owndesk-locale", value: "en", url: env.APP_URL }])
  await page.reload()
  await page.getByText("Verified spending").waitFor()
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  console.log(
    "PASS: wallet UI at 390px in both languages; click, unknown and merchant receipts not counted; concurrent review once; 0.10+0.20=0.30 USD, EUR separate, undo and refund preserve all four task actions; no external purchase"
  )
} finally {
  await browser.close()
  await pool.query("DELETE FROM tasks WHERE id=$1", [task])
  await pool.end()
}
