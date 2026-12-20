import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { mkdir, writeFile, rm } from "node:fs/promises"
import path from "node:path"
import { chromium } from "playwright"
import { pool } from "@/db"
import { env, artifactDir } from "@/lib/env"
import { readUpload } from "@/lib/uploads"
import { setSettings } from "@/lib/config"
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
const {
  rows: [{ id: agent }],
} = await pool.query("SELECT id FROM agents ORDER BY created_at,id LIMIT 1")
const browser = await chromium.launch()
const scope = randomUUID(),
  result = randomUUID(),
  artifact = randomUUID(),
  dir = path.join(artifactDir, scope),
  content = "date,value\n2026-10-31,18\n",
  name = "source-" + scope + ".csv"
const goal = "Review this file " + scope
try {
  await setSettings([
    { key: keys[0], value: randomUUID() },
    { key: keys[1], value: "http://127.0.0.1:1/v1" },
    { key: keys[2], value: "custom/device" },
  ])
  await mkdir(dir, { recursive: true })
  await writeFile(path.join(dir, name), content)
  await pool.query(
    "INSERT INTO tasks(id,owner_id,agent_id,source,request_key,request_payload,goal,status,completion_contract,config_snapshot,budget,created_at,updated_at) VALUES($1,$2,$3,'web',$1,'{}','Fixture output','completed','{}','{}','{}',now(),now())",
    [result, owner, agent]
  )
  await pool.query(
    "INSERT INTO artifacts(id,task_id,name,storage_path,media_type,size,verification,created_at) VALUES($1,$2,$3,$4,'text/csv',$5,'{}',now())",
    [artifact, result, "export.csv", path.join(scope, name), Buffer.byteLength(content)]
  )
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  page.setDefaultTimeout(14000)
  await page.addInitScript({ path: "tests/device-browser.js" })
  const manifest = await (
    await page.request.get(env.APP_URL + "/manifest.webmanifest")
  ).json()
  assert.equal(manifest.share_target.action, "/device/share")
  assert.equal(manifest.file_handlers[0].action, "/device")
  await page.goto(env.APP_URL + "/login")
  await page.locator("input[name=email]").fill("reader@example.test")
  await page.locator("input[type=password]").fill(password)
  await page.getByRole("button", { name: "登录", exact: true }).click()
  await page.waitForURL((u) => u.pathname !== "/login")
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
  })
  await page.goto(env.APP_URL + "/device")
  await page.getByRole("button", { name: "连接文件夹" }).click()
  await page.getByText("只读 · inbox").waitFor()
  const pick = page.getByLabel("选择文件夹中的文件", { exact: true })
  assert.equal(await pick.locator("option").count(), 2)
  await pick.selectOption("0")
  await page.getByText(/local.csv · /).waitFor()
  await page.getByRole("button", { name: "断开并清空选择" }).click()
  assert.equal(await page.getByText(/local.csv · /).count(), 0)
  await page.evaluate(() => window.dispatchEvent(new Event("test-open")))
  await page.getByText(/local.csv · /).waitFor()
  await page.getByRole("button", { name: "移除", exact: true }).click()
  await page.getByRole("button", { name: "另存到设备" }).first().click()
  await page.getByText("已保存 " + Buffer.byteLength(content) + " 字节").waitFor()
  assert.equal(
    await page.evaluate(async () => {
      const root = await navigator.storage.getDirectory()
      return (await (await root.getFileHandle("export.csv")).getFile()).text()
    }),
    content
  )
  console.log(
    "PASS: real Chromium file handles with picker and open-with events supplied by fixture; selected root only, disconnected, saved artifact read back exactly"
  )
  await page.evaluate(
    ({ name, content }) => {
      const f = document.createElement("form")
      f.method = "POST"
      f.action = "/device/share"
      f.enctype = "multipart/form-data"
      const text = document.createElement("input")
      text.name = "text"
      text.value = "Shared note"
      f.append(text)
      const data = new DataTransfer()
      data.items.add(new File([content], name, { type: "text/csv" }))
      const input = document.createElement("input")
      input.type = "file"
      input.name = "files"
      input.files = data.files
      f.append(input)
      document.body.append(f)
      f.submit()
    },
    { name, content }
  )
  await page.getByLabel("分享的内容").waitFor()
  assert.equal(await page.getByLabel("分享的内容").inputValue(), "Shared note")
  assert.equal(
    (await pool.query("SELECT id FROM task_uploads WHERE name=$1", [name])).rowCount,
    0
  )
  assert(!page.url().includes("Shared") && !page.url().includes("share="))
  await page.getByLabel("交办要求").fill(goal)
  await page.getByRole("button", { name: "交办所选内容" }).click()
  await page.waitForURL((u) => u.pathname === "/tasks" && u.searchParams.has("task"))
  const id = new URL(page.url()).searchParams.get("task")!
  const {
    rows: [task],
  } = await pool.query(
    "SELECT goal,config_snapshot FROM tasks t JOIN dbos.workflow_status w ON w.workflow_uuid=t.id||':1' WHERE t.id=$1 AND owner_id=$2",
    [id, owner]
  )
  assert.match(task.goal, /Shared note/)
  assert.equal(task.config_snapshot.attachments.length, 1)
  const file = await readUpload(owner, task.config_snapshot.attachments[0].id)
  assert.equal(file.bytes.toString(), content)
  await page
    .context()
    .addCookies([{ name: "owndesk-locale", value: "en", url: env.APP_URL }])
  await page.goto(env.APP_URL + "/device")
  await page.getByRole("button", { name: "Assign selection" }).waitFor()
  assert.equal(await page.getByText(name, { exact: false }).count(), 0)
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  console.log(
    "PASS: manifest, actual service worker multipart share, no upload before submit, DBOS task " +
      id +
      ", attachment bytes match; no draft after navigation; English 390px"
  )
} finally {
  await browser.close()
  await pool.query(
    "DELETE FROM dbos.workflow_status WHERE status='ENQUEUED' AND workflow_uuid IN (SELECT id||':1' FROM tasks WHERE goal LIKE $1)",
    [goal + "%"]
  )
  await pool.query("DELETE FROM tasks WHERE goal LIKE $1 OR id=$2", [goal + "%", result])
  const { rows } = await pool.query(
    "DELETE FROM task_uploads WHERE name=$1 RETURNING id",
    [name]
  )
  for (const row of rows)
    await rm(path.join(artifactDir, "uploads", row.id), { recursive: true, force: true })
  await rm(dir, { recursive: true, force: true })
  await setSettings(keys.map((key) => ({ key, value: null })))
  await pool.end()
}
