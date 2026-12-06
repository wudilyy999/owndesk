// Preference correction through real memory/chat/routine storage, with a scripted model.
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { execFileSync } from "node:child_process"
import { mkdir, writeFile } from "node:fs/promises"
import path from "node:path"
import pg from "pg"
import { MockLanguageModelV3 } from "ai/test"
process.loadEnvFile(".env")
const database = `agent_preference_${randomUUID().replaceAll("-", "")}`,
  directory = path.resolve("data/experiments", database)
await mkdir(directory, { recursive: true })
const url = new URL(process.env.DATABASE_URL!),
  admin = new pg.Client({ connectionString: url.toString() })
await admin.connect()
await admin.query(`CREATE DATABASE "${database}"`)
url.pathname = `/${database}`
process.env.DATABASE_URL = url.toString()
let passed = false
const checks: string[] = []
try {
  execFileSync(process.execPath, ["--import", "tsx", "scripts/migrate.ts"], {
    env: process.env,
    stdio: "pipe",
  })
  const { pool } = await import("@/db"),
    { closeDurableClient } = await import("@/lib/durable")
  const { setSetting } = await import("@/lib/config")
  await setSetting("provider.custom.baseUrl", "http://127.0.0.1:1/v1")
  await setSetting("provider.custom.apiKey", randomUUID())
  const {
    addNote,
    updateNote,
    saveSummary,
    memoryView,
    recallNotes,
    applyToCurrentMemory,
    listChanges,
    undoChange,
  } = await import("@/lib/companion/memory")
  const { taskMemoryContext } = await import("@/lib/task-memory"),
    { withdrawnMemory } = await import("@/lib/companion/forgotten")
  const { companionChat } = await import("@/lib/companion/chat"),
    { buildChatContext, readCheckpoint } = await import("@/lib/companion/context")
  const { buildInstructions } = await import("@/lib/agent/instructions"),
    { saveRoutine, freezeRoutine } = await import("@/lib/routines"),
    { submitTask } = await import("@/lib/tasks")
  const owner = "preference-owner",
    agent = randomUUID(),
    other = randomUUID(),
    oldSource = randomUUID(),
    recent = randomUUID()
  const oldValue = `table-old-${randomUUID()}`,
    newValue = `bullets-new-${randomUUID()}`,
    oldFact = `报告偏好：${oldValue}`,
    newFact = `报告偏好：${newValue}`
  await pool.query(
    "INSERT INTO owners(id,user_id,time_zone,created_at) VALUES(1,$1,'Asia/Taipei',now())",
    [owner]
  )
  for (const id of [agent, other])
    await pool.query(
      "INSERT INTO agents(id,name,role,glyph,model,created_at,updated_at) VALUES($1,'Preference','Companion','test','custom/local',now(),now())",
      [id]
    )
  await (
    await import("@/lib/companion/store")
  ).updateCompanion(owner, agent, { typingPace: "off" })
  await pool.query(
    "INSERT INTO companion_messages(id,agent_id,role,kind,content,channel,created_at) VALUES($1,$2,'user','text',$3,'web',now()-interval '1 day')",
    [oldSource, agent, oldFact]
  )
  const note = await addNote(agent, oldFact, "user", "active", {
    actor: "user",
    origin: "memory",
    messageId: oldSource,
  })
  const summary = await saveSummary(
    agent,
    {
      id: null,
      topic: "Reports",
      content: "The owner expects structured tabular reports. stale-topic-paraphrase",
      covers: [note.id],
    },
    { actor: "model", origin: "organize" }
  )
  const before = await memoryView(agent),
    privacy = (await withdrawnMemory(agent)).revision
  const original = (
    await pool.query("SELECT created_at FROM companion_messages WHERE id=$1", [oldSource])
  ).rows[0]
  await pool.query("INSERT INTO settings(key,value,updated_at) VALUES($1,$2,now())", [
    `companion.context.${agent}`,
    JSON.stringify({
      summary: "The owner wants reports in tables. stale-chat-paraphrase",
      through: { at: original.created_at.toISOString(), id: oldSource },
      folded: 1,
      memoryRevision: privacy,
      forgetCheckedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }),
  ])
  const routine = await saveRoutine({
    name: "Preference report",
    agentId: agent,
    prompt: "Write a report using my current preferences",
    schedule: { kind: "daily", time: "09:00" },
    enabled: false,
    timeZone: "Asia/Taipei",
    missedRunPolicy: "latest",
    completionContract: { requireHumanReview: false },
    budget: {},
  })
  const frozen = await freezeRoutine(
    routine,
    owner,
    new Date("2026-12-06T01:00:00Z"),
    randomUUID()
  )
  await updateNote(agent, note.id, newFact, {
    actor: "user",
    origin: "memory",
    messageId: recent,
    reason: "Owner changed the report format",
  })
  await pool.query(
    "INSERT INTO companion_messages(id,agent_id,role,kind,content,channel,created_at) VALUES($1,$2,'user','text',$3,'web',now())",
    [recent, agent, `Please use ${newValue} from now on`]
  )
  let staleApplied = false
  assert.equal(
    await applyToCurrentMemory(agent, before, async () => {
      staleApplied = true
    }),
    false
  )
  assert.equal(staleApplied, false)
  assert.equal(
    (await memoryView(agent)).summaries.some((s) => s.id === summary.id),
    false
  )
  assert.equal((await memoryView(other)).notes.length, 0)
  const recalled = await recallNotes(agent, { page: 1 })
  assert(JSON.stringify(recalled).includes(newValue))
  assert(!JSON.stringify(recalled).includes(oldValue))
  const context = await buildChatContext({
    agentId: agent,
    name: "Preference",
    timeZone: "Asia/Taipei",
    now: new Date(),
    currentUserId: recent,
    window: 128000,
    fixedTokens: () => 0,
    model: new MockLanguageModelV3({
      doGenerate: async () => {
        throw new Error("Short history must not be compressed")
      },
    }),
  })
  assert.equal(context.summary, null)
  assert.equal((await readCheckpoint(agent)).checkpoint, null)
  assert(context.rows.some((row) => row.id === recent && row.content.includes(newValue)))
  assert(!JSON.stringify(context).includes(oldValue))
  const prompts: string[] = []
  const model = new MockLanguageModelV3({
    doStream: async (options) => {
      const text = JSON.stringify(options.prompt)
      prompts.push(text)
      const answer = text.includes(newValue) ? newValue : "MISSING"
      return {
        stream: new ReadableStream({
          start(c) {
            c.enqueue({ type: "stream-start", warnings: [] })
            c.enqueue({ type: "text-start", id: "t" })
            c.enqueue({ type: "text-delta", id: "t", delta: answer })
            c.enqueue({ type: "text-end", id: "t" })
            c.enqueue({
              type: "finish",
              finishReason: { unified: "stop", raw: undefined },
              usage: {
                inputTokens: { total: 100, noCache: 100, cacheRead: 0, cacheWrite: 0 },
                outputTokens: { total: 20, text: 20, reasoning: 0 },
              },
            })
            c.close()
          },
        }),
      }
    },
  })
  const reply = await companionChat(
    {
      ownerId: owner,
      agentId: agent,
      text: "How should the next report be formatted?",
      clientRequestId: randomUUID(),
    },
    { model, price: { kind: "local" }, contextWindow: 128000 }
  )
  assert.equal(reply.replies[0].content, newValue)
  for (const prompt of prompts) {
    assert(prompt.includes(newValue))
    assert(!prompt.includes(oldValue))
    assert(!prompt.includes("stale-chat-paraphrase"))
    assert(!prompt.includes("stale-topic-paraphrase"))
  }
  checks.push(
    "owner correction changes recall and the next cross-session reply; stale topic and chat summaries are withheld; recent turns stay verbatim; stale memory writers cannot overwrite it"
  )
  const task = await submitTask(owner, "routine", frozen.input),
    snapshot = (
      await pool.query("SELECT config_snapshot FROM tasks WHERE id=$1", [task.taskId])
    ).rows[0].config_snapshot
  const live = await taskMemoryContext(agent),
    workerInput = buildInstructions({ ...snapshot, ...live }, new Date().toISOString())
  assert(workerInput.includes(newValue))
  assert(!workerInput.includes(oldValue))
  assert(!workerInput.includes("stale-topic-paraphrase"))
  assert.equal(snapshot.historyPrivacy, (await withdrawnMemory(agent)).revision)
  const same = await submitTask(owner, "routine", frozen.input)
  assert.equal(same.taskId, task.taskId)
  const change = (await listChanges(agent)).find(
    (c) => c.op === "update" && c.memoryId === note.id
  )!
  await undoChange(agent, change.id)
  assert(JSON.stringify(await recallNotes(agent, { page: 1 })).includes(oldValue))
  assert(!JSON.stringify(await recallNotes(agent, { page: 1 })).includes(newValue))
  assert((await withdrawnMemory(agent)).revision !== privacy)
  checks.push(
    "a routine frozen before correction admits one stable task using the current preference; undo is a new privacy revision and removes the superseded value"
  )
  const result = {
    passed: true,
    checks,
    taskId: task.taskId,
    memoryId: note.id,
    changeId: change.id,
    chatCalls: prompts.length,
    summaryCalls: 0,
  }
  await writeFile(path.join(directory, "result.json"), JSON.stringify(result, null, 2))
  console.log(JSON.stringify({ ...result, directory }, null, 2))
  await closeDurableClient()
  await pool.end()
  passed = true
} finally {
  if (passed) await admin.query(`DROP DATABASE "${database}" WITH (FORCE)`)
  await admin.end()
}
