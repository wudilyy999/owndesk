// Browser readback from the PostgreSQL fixture created by test:task:team.
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { hashPassword } from "better-auth/crypto"
import { chromium } from "playwright"
import { pool } from "@/db"
const app = new URL(process.env.APP_URL!)
assert.equal(app.hostname, "127.0.0.1")
const review = process.argv.includes("--review")
assert.equal(
  new URL(process.env.DATABASE_URL!).pathname,
  review ? "/subagent_probe" : "/task_team_probe"
)
const email = `${randomUUID()}@fixture.test`,
  password = randomUUID(),
  {
    rows: [task],
  } = await pool.query(
    review
      ? "SELECT id,owner_id FROM tasks WHERE source='improvement' LIMIT 1"
      : "SELECT id,owner_id FROM tasks WHERE goal='team'"
  )
assert(task)
const workerAddress = new URL(process.env.WORKER_INTERNAL_URL ?? "http://127.0.0.1:58395")
assert.equal(workerAddress.hostname, "127.0.0.1")
const { workerHttpServer } = await import("@/worker/server")
const worker = workerHttpServer()
await new Promise<void>((resolve, reject) =>
  worker.once("error", reject).listen(Number(workerAddress.port), "127.0.0.1", resolve)
)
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
  if (review) {
    await page.goto(new URL("/versions", app).href)
    const panel = page.getByRole("region", { name: "源码审查" }).first()
    await panel.getByRole("button", { name: "逐文件审查" }).click()
    await panel.getByRole("button", { name: "lib/contract.ts", exact: true }).click()
    await panel.getByRole("button", { name: /\+export const term = 60/ }).click()
    await panel.getByLabel("行内反馈").fill("Browser review: confirm units")
    const sent = page.waitForResponse(
      (r) =>
        r.url().endsWith("/review") && r.request().postDataJSON()?.action === "comment"
    )
    await panel.getByRole("button", { name: "按这条反馈从此版继续改" }).click()
    assert.equal((await sent).status(), 200)
    await panel.getByText(/已从此轮创建修改提案/).waitFor()
    console.log(
      "PASS: authenticated browser selected a changed file and line, submitted a pinned review note, and received an independent fork."
    )
  } else {
    await page.goto(new URL("/?task=" + task.id, app).href)
    const panel = page.getByRole("region", { name: "并行子任务" })
    await panel.waitFor({ timeout: 12000 }).catch(async (e) => {
      console.error(
        (await page.locator("main").allTextContents()).join(" ").slice(0, 1800)
      )
      throw e
    })
    await panel.getByText("已完成 · A", { exact: true }).click()
    await panel.getByText("Report A", { exact: true }).waitFor()
    await panel.locator("details[open]").getByText("依据：A", { exact: true }).waitFor()
    await panel.getByText("费用：$0.000025", { exact: true }).first().waitFor()
    await panel.getByText("已中断 · interrupt", { exact: true }).waitFor()
    await panel.getByText("已取消 · parent stops", { exact: true }).waitFor()
    await panel.getByText("已完成 · guide A", { exact: true }).waitFor()
    await panel.getByText("已完成 · fork A", { exact: true }).click()
    await panel.getByRole("button", { name: "让主助手采用此报告" }).last().waitFor()
    const forkCard = panel.locator("details").filter({ hasText: "已完成 · fork A" })
    const sent = page.waitForResponse(
      (r) => r.url().endsWith("/children") && r.request().method() === "POST"
    )
    await forkCard.getByRole("button", { name: "让主助手采用此报告" }).click()
    assert.equal((await sent).status(), 200)
    assert(
      (
        await pool.query(
          "SELECT payload->>'text' AS text FROM task_events WHERE type='owner_supplement' AND task_id=$1 ORDER BY seq DESC LIMIT 1",
          [task.id]
        )
      ).rows[0].text.includes("Report fork A")
    )
    assert.equal(await panel.locator("details").count(), 8)
    console.log(
      "PASS: signed-in home, task deep link and eight actual child records including guidance and fork rendered from SSE: report, receipt ID, cost, cancellation and restart."
    )
  }
} finally {
  worker.closeAllConnections()
  await new Promise<void>((r) => worker.close(() => r()))
  await browser.close()
  await pool.query('DELETE FROM "user" WHERE id=$1 AND email=$2', [task.owner_id, email])
  await pool.end()
}
