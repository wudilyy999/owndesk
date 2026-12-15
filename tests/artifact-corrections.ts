import assert from "node:assert/strict"
import path from "node:path"
import { writeFile, mkdir, rm, readFile } from "node:fs/promises"
import { randomUUID } from "node:crypto"
import { chromium } from "playwright"
import { db, pool } from "@/db"
import { agents } from "@/db/schema"
import { artifactDir, env } from "@/lib/env"
import { setEvolutionEnabled, evolutionEnabled } from "@/lib/evolution/store"
import { submitTask } from "@/lib/tasks"
import { closeDurableClient } from "@/lib/durable"
import { setSettings } from "@/lib/config"
import { buildInstructions } from "@/lib/agent/instructions"
import { agentSnapshot } from "@/lib/agent/snapshot"
import {
  monitorCorrections,
  correctionHistory,
  sourceArtifact,
  correctedFile,
  saveCorrection,
} from "@/lib/evolution/corrections"
import { listWeaknesses } from "@/lib/evolution/weaknesses"
import {
  ensurePersonalSuite,
  readPersonalSuite,
} from "@/lib/evolution/personal-evaluation"
import { publicPersonalCases } from "@/lib/evolution/personal-suite"

assert.equal(new URL(env.DATABASE_URL).pathname, "/library_probe")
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
  0,
  "Use a disposable database without a configured provider"
)
const before = await evolutionEnabled(),
  scope = randomUUID(),
  suite = randomUUID(),
  other = randomUUID()
const [agent] = await db
  .insert(agents)
  .values({
    id: scope,
    name: "Regression example",
    role: "Analyst",
    model: "custom/test",
    glyph: "Q",
  })
  .returning()
const name = "报价-" + scope + ".csv"
const dir = path.join(artifactDir, scope)
const header = "客户,单价,数量,运费,总价\n"
const source = header + "PrivateVendor,100,2,30,200\nB,5,4,2,20"
const snapshot = () => agentSnapshot(agent, owner, "UTC", true, false)
async function deliver(text: string, config: object = {}, filename = name) {
  const task = randomUUID(),
    artifact = randomUUID()
  await pool.query(
    `INSERT INTO tasks(id,owner_id,agent_id,source,request_key,request_payload,goal,status,completion_contract,config_snapshot,budget,created_at,updated_at) VALUES($1,$2,$3,'web',$1,'{}','Test output','completed','{}',$4,'{}',now(),now())`,
    [task, owner, scope, JSON.stringify(config)]
  )
  await writeFile(path.join(dir, artifact), text)
  await pool.query(
    `INSERT INTO artifacts(id,task_id,name,storage_path,media_type,size,verification,created_at) VALUES($1,$2,$3,$4,'text/csv',$5,'{}',now())`,
    [artifact, task, filename, path.join(scope, artifact), Buffer.byteLength(text)]
  )
  return artifact
}
const browser = await chromium.launch()
try {
  await mkdir(dir, { recursive: true })
  await setSettings([
    { key: provider[0], value: randomUUID() },
    { key: provider[1], value: "http://127.0.0.1:1/v1" },
  ])
  await setEvolutionEnabled(true)
  const baseline = await snapshot()
  const id = await deliver(source, baseline)
  await assert.rejects(sourceArtifact("foreign", id), { status: 404 })
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  page.setDefaultTimeout(15000)
  await page.goto(env.APP_URL + "/login")
  await page.locator("input[name=email]").fill("reader@example.test")
  await page.locator("input[type=password]").fill(password)
  await page.getByRole("button", { name: "登录", exact: true }).click()
  await page.waitForURL((u) => u.pathname !== "/login")
  const open = env.APP_URL + "/corrections?artifact=" + id
  await page.goto(open)
  const preview = async () => {
    await page.getByLabel("要更正的列").selectOption("总价")
    await page.getByLabel("正确数值").fill("230")
    await page.getByRole("button", { name: "预览更正" }).click()
    await page.getByText("总价 = 单价 × 数量 + 运费").waitFor()
  }
  await preview()
  await page.getByRole("button", { name: "只改这次" }).first().click()
  await page.getByText("原件修改 1 处", { exact: true }).waitFor()
  assert(!("correctionIds" in (await snapshot())))
  await page.goto(open)
  await preview()
  await page.getByRole("button", { name: "以后都这样" }).click()
  await page.getByText(/合成复验：修订前 0\/2，修订后 2\/2/).waitFor()
  const [stored] = (await correctionHistory(owner, id)).filter((item) => item.recurring)
  assert(stored)
  const request = {
    agentId: scope,
    goal: "Create " + name,
    clientRequestId: randomUUID(),
    completionContract: { requireHumanReview: false },
    budget: {},
  }
  const { taskId } = await submitTask(owner, "web", request)
  const accepted = async () =>
    (
      await pool.query(
        "SELECT config_snapshot FROM tasks t JOIN dbos.workflow_status w ON w.workflow_uuid=t.id||':1' WHERE t.id=$1",
        [taskId]
      )
    ).rows[0].config_snapshot
  const updated = await accepted()
  assert.match(buildInstructions(updated, new Date().toISOString()), /运费/)
  assert.doesNotMatch(
    buildInstructions(updated, new Date().toISOString()),
    /PrivateVendor/
  )
  console.log(
    "PASS: submitTask and DBOS admission freeze the learned rule without original rows"
  )
  assert.deepEqual(updated.correctionIds, [stored.id])
  assert.match(updated.instructions, /运费/)
  const revised = await page.request.get(
    env.APP_URL + "/api/artifacts/" + id + "/revisions?rule=" + stored.id
  )
  assert.equal(await revised.text(), header + "PrivateVendor,100,2,30,230\nB,5,4,2,22")
  assert.equal(await readFile(path.join(dir, id), "utf8"), source)
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  console.log(
    "PASS: mobile correction preview, once vs long-term, learned freight, original retained; revised file downloaded"
  )
  const personal = await ensurePersonalSuite(suite, owner, scope)
  assert.equal(personal.cases.length, 8)
  assert.equal(publicPersonalCases(personal).length, 4)
  assert.doesNotMatch(JSON.stringify(personal), /PrivateVendor|总价|运费|报价-/)
  await assert.rejects(correctedFile("foreign", stored.id, id), { status: 404 })
  await setEvolutionEnabled(false)
  assert(!("correctionIds" in (await snapshot())))
  await setEvolutionEnabled(true)
  await deliver(header + "Clean,8,3,2,26", updated)
  const mistake = await deliver(header + "Return,9,3,2,27", updated)
  await deliver("columns,changed\n10,20", updated)
  await deliver(source, baseline)
  await deliver(source, updated, "other.csv")
  const counts = await Promise.all([monitorCorrections(), monitorCorrections()])
  assert.equal(counts[0] + counts[1], 3)
  assert.equal(await monitorCorrections(), 0)
  const history = (await correctionHistory(owner, mistake))[0]
  assert.deepEqual(history.checks.map((c) => c.outcome).sort(), [
    "matched",
    "recurred",
    "unverified",
  ])
  assert.equal(
    (await correctedFile(owner, stored.id, mistake)).content,
    header + "Return,9,3,2,29"
  )
  const issues = await listWeaknesses(owner, scope)
  assert.equal(issues.length, 1)
  assert.equal(issues[0].sources.length, 1)
  assert.doesNotMatch(JSON.stringify(issues), /PrivateVendor|总价|运费|报价-/)
  await page.reload()
  await page.getByText("后续交付：符合 1 次，复发 1 次，待核验 1 次").waitFor()
  await page.getByRole("button", { name: "撤销做法" }).click()
  await page.getByText(/· 已撤销/).waitFor()
  assert(!("correctionIds" in (await snapshot())))
  assert.equal((await submitTask(owner, "web", request)).taskId, taskId)
  assert.deepEqual(await accepted(), updated)
  await page
    .context()
    .addCookies([{ name: "owndesk-locale", value: "en", url: env.APP_URL }])
  await page.reload()
  const previewButton = page.getByRole("button", { name: "Preview changes" })
  await previewButton.focus()
  assert(await previewButton.evaluate((button) => button === document.activeElement))
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await assert.rejects(correctedFile(owner, stored.id, mistake), { status: 404 })
  await deliver(source, updated)
  assert.equal(await monitorCorrections(), 0)
  assert.equal((await ensurePersonalSuite(other, owner, scope)).cases.length, 6)
  assert.deepEqual(await readPersonalSuite(suite, owner), personal)
  console.log(
    "PASS: 8 frozen cases / 4 public prompts, matching tasks only, 1 pass + 1 recurrence + 1 unknown, dedupe, scoped revocation, new suite returns to 6"
  )
  const note = await deliver("Old phrase", baseline, "private.txt")
  const example = { kind: "text", before: "Old", after: "updated" }
  const key = randomUUID()
  const [first, second] = await Promise.all([
    saveCorrection(owner, key, note, example, 0, true),
    saveCorrection(owner, key, note, example, 0, true),
  ])
  assert.equal(first.id, second.id)
  assert.equal((await correctedFile(owner, key, note)).content, "updated phrase")
  console.log("PASS: concurrent identical requests, text correction and download")
} finally {
  await browser.close()
  await pool.query("DELETE FROM settings WHERE key=ANY($1::text[])", [
    [
      "evolution.suite." + suite,
      "evolution.suite." + other,
      ...(await listWeaknesses(owner, scope)).map(
        (issue) => "evolution.weakness." + issue.id
      ),
    ],
  ])
  await closeDurableClient()
  await setSettings(provider.map((key) => ({ key, value: null })))
  await pool.query(
    "DELETE FROM dbos.workflow_status WHERE workflow_uuid IN (SELECT id||':1' FROM tasks WHERE agent_id=$1)",
    [scope]
  )
  await pool.query("DELETE FROM tasks WHERE agent_id=$1", [scope])
  await pool.query("DELETE FROM threads WHERE agent_id=$1", [scope])
  await pool.query("DELETE FROM agents WHERE id=$1", [scope])
  await setEvolutionEnabled(before)
  await rm(dir, { recursive: true, force: true })
  await pool.end()
}
