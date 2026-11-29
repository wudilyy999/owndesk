// Browser readback from the PostgreSQL fixture created by test:task:team.
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { hashPassword } from "better-auth/crypto"
import { chromium } from "playwright"
import { pool } from "@/db"
const app = new URL(process.env.APP_URL!)
assert.equal(app.hostname, "127.0.0.1")
assert.equal(new URL(process.env.DATABASE_URL!).pathname, "/task_team_probe")
const email = `${randomUUID()}@fixture.test`,
  password = randomUUID(),
  {
    rows: [task],
  } = await pool.query("SELECT id,owner_id FROM tasks WHERE goal='team'")
assert(task)
const browser = await chromium.launch()
try {
  await pool.query(
    'INSERT INTO "user"(id,name,email,"emailVerified","createdAt","updatedAt") VALUES($1,\'Owner\',$2,true,now(),now())',
    [task.owner_id, email]
  )
  await pool.query(
    'INSERT INTO account(id,"accountId","providerId","userId",password,"createdAt","updatedAt") VALUES($1,$2,\'credential\',$2,$3,now(),now())',
    [randomUUID(), task.owner_id, await hashPassword(password)]
  )
  const page = await browser.newPage()
  page.on("pageerror", (e) => console.error(e.stack))
  page.on("response", (r) => {
    if (r.status() >= 400) console.error(r.status(), new URL(r.url()).pathname)
  })
  const auth = await page.request.post(new URL("/api/auth/sign-in/email", app).href, {
    data: { email, password },
    headers: { Origin: app.origin },
  })
  assert.equal(auth.status(), 200)
  await page.goto(app.href)
  await page.getByPlaceholder("发消息").waitFor()
  await page.goto(new URL("/?task=" + task.id, app).href)
  const panel = page.getByRole("region", { name: "并行子任务" })
  await panel.waitFor({ timeout: 12000 }).catch(async (e) => {
    console.error((await page.locator("main").allTextContents()).join(" ").slice(0, 1800))
    throw e
  })
  await panel.getByText("已完成 · A", { exact: true }).click()
  await panel.getByText("Report A", { exact: true }).waitFor()
  await panel.getByText("依据：A", { exact: true }).waitFor()
  await panel.getByText("费用：$0.000025", { exact: true }).first().waitFor()
  await panel.getByText("已中断 · interrupt", { exact: true }).waitFor()
  await panel.getByText("已取消 · parent stops", { exact: true }).waitFor()
  assert.equal(await panel.locator("details").count(), 5)
  console.log(
    "PASS: signed-in home, task deep link and five actual child records rendered from SSE: report, receipt ID, cost, cancellation and restart."
  )
} finally {
  await browser.close()
  await pool.query('DELETE FROM "user" WHERE id=$1 AND email=$2', [task.owner_id, email])
  await pool.end()
}
