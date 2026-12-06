// Real PostgreSQL + DBOS admission with a scripted model; no workstation or cloud calls.
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { execFileSync } from "node:child_process"
import pg from "pg"
import { MockLanguageModelV3 } from "ai/test"

process.loadEnvFile(".env")
const database = `agent_auto_start_${randomUUID().replaceAll("-", "")}`
const url = new URL(process.env.DATABASE_URL!)
const admin = new pg.Client({ connectionString: url.toString() })
await admin.connect()
await admin.query(`CREATE DATABASE "${database}"`)
url.pathname = `/${database}`
process.env.DATABASE_URL = url.toString()
let passed = false
try {
  execFileSync(process.execPath, ["--import", "tsx", "scripts/migrate.ts"], {
    env: process.env,
    stdio: "pipe",
  })
  const { pool } = await import("@/db")
  const { closeDurableClient } = await import("@/lib/durable")
  const { companionChat } = await import("@/lib/companion/chat")
  const { startChatErrand, confirmErrand } = await import("@/lib/companion/errands")
  const { updateCompanion } = await import("@/lib/companion/store")
  const { setSetting } = await import("@/lib/config")
  const ownerId = "auto-start-owner",
    agentId = randomUUID()
  await pool.query(
    "INSERT INTO owners(id,user_id,time_zone,created_at) VALUES(1,$1,'UTC',now())",
    [ownerId]
  )
  await pool.query(
    "INSERT INTO agents(id,name,role,glyph,model,created_at,updated_at) VALUES($1,'Test','Companion','test','custom/mock',now(),now())",
    [agentId]
  )
  await updateCompanion(ownerId, agentId, { typingPace: "off" })
  // Task admission validates a configured provider even while this suite scripts chat responses.
  await setSetting("provider.custom.baseUrl", "http://127.0.0.1:1/v1")
  await setSetting("provider.custom.apiKey", randomUUID())
  const count = async () =>
    Number((await pool.query("SELECT count(*) FROM tasks")).rows[0].count)
  const text = (value: string) => [
    { type: "text-start", id: "t" },
    { type: "text-delta", id: "t", delta: value },
    { type: "text-end", id: "t" },
  ]
  const call = (start = true, goal = "Write a synthetic brief to brief.md") => ({
    type: "tool-call",
    toolCallId: randomUUID(),
    toolName: "propose_errand",
    input: JSON.stringify({ goal, start }),
  })
  const script = (steps: Array<Array<Record<string, unknown>>>) => {
    let index = 0
    return new MockLanguageModelV3({
      doStream: async () => {
        const parts = steps[Math.min(index++, steps.length - 1)]
        return {
          stream: new ReadableStream({
            start(controller) {
              controller.enqueue({ type: "stream-start", warnings: [] })
              for (const part of parts) controller.enqueue(part as never)
              controller.enqueue({
                type: "finish",
                finishReason: {
                  unified: parts.some((p) => p.type === "tool-call")
                    ? "tool-calls"
                    : "stop",
                  raw: undefined,
                },
                usage: {
                  inputTokens: {
                    total: 1000,
                    noCache: 1000,
                    cacheRead: 0,
                    cacheWrite: 0,
                  },
                  outputTokens: { total: 100, text: 100, reasoning: 0 },
                },
              })
              controller.close()
            },
          }),
        }
      },
    })
  }
  const deps = (steps: Array<Array<Record<string, unknown>>>) => ({
    model: script(steps),
    price: null,
  })
  try {
    // Standard access cannot be escalated by a model's start=true.
    const pending = await companionChat(
      { ownerId, agentId, text: "Write the brief" },
      deps([[call()], text("Please confirm")])
    )
    assert.equal(await count(), 0)
    assert.equal(
      pending.replies.find((m) => m.kind === "errand_proposal")?.metadata?.status,
      "pending"
    )
    await setSetting("agent.workstationAccess", "full")
    await companionChat(
      { ownerId, agentId, text: "Write the brief with all tools" },
      deps([[call()], text("Please confirm")])
    )
    assert.equal(await count(), 0)
    await setSetting("agent.workstationAccess", "unattended")
    // Ordinary advice and missing information remain a conversation.
    await companionChat(
      { ownerId, agentId, text: "How would you organize my files?" },
      deps([text("By type")])
    )
    await companionChat(
      { ownerId, agentId, text: "Read my account" },
      deps([text("Which account?")])
    )
    assert.equal(await count(), 0)
    // A direct assignment has a confirmed card, the same source chat, and frozen Full Access.
    const clientRequestId = randomUUID()
    const direct = await companionChat(
      { ownerId, agentId, text: "Write a synthetic brief", clientRequestId },
      deps([[call()], text("Started")])
    )
    const card = direct.replies.find((m) => m.kind === "errand_proposal")
    assert(card, "Full Access must return its real admitted task card")
    const taskId = String(card.metadata!.taskId)
    assert.equal(card.metadata!.automatic, true)
    assert.equal(card.metadata!.status, "confirmed")
    assert.equal(await count(), 1)
    const task = (await pool.query("SELECT * FROM tasks WHERE id=$1", [taskId])).rows[0]
    assert.equal(
      Number(
        (
          await pool.query(
            "SELECT count(*) FROM dbos.workflow_status WHERE workflow_uuid=$1",
            [`${taskId}:1`]
          )
        ).rows[0].count
      ),
      1
    )
    assert.equal(task.source, "companion")
    assert.equal(task.config_snapshot.preauthorizedActions, true)
    assert.equal(task.config_snapshot.workstationAccess, "full")
    assert(
      task.config_snapshot.companionContext.messages.some(
        (m: { id: string }) => m.id === direct.user.id
      )
    )
    const replay = await companionChat(
      { ownerId, agentId, text: "Write a synthetic brief", clientRequestId },
      {
        model: new MockLanguageModelV3({
          doStream: async () => {
            throw new Error("Replay must not call a model")
          },
        }),
        price: null,
      }
    )
    assert.equal(replay.replies.find((m) => m.id === card.id)?.metadata?.taskId, taskId)
    assert.equal(
      (await confirmErrand(ownerId, card.id, { workstationAccess: "unattended" })).taskId,
      taskId
    )
    await assert.rejects(
      companionChat(
        { ownerId, agentId, text: "Another request", clientRequestId },
        deps([text("unused")])
      ),
      { status: 409 }
    )
    await assert.rejects(
      startChatErrand("another-owner", agentId, direct.user.id, "wrong"),
      { status: 404 }
    )
    assert.equal(await count(), 1)
    // A started task's source cannot be rewritten. Plain chat regeneration stays read-only.
    await assert.rejects(
      companionChat(
        { ownerId, agentId, text: "", redo: "regenerate" },
        deps([[call()], text("unused")])
      ),
      { status: 409 }
    )
    await companionChat(
      { ownerId, agentId, text: "What next?" },
      deps([text("Wait for the task")])
    )
    await companionChat(
      { ownerId, agentId, text: "", redo: "regenerate" },
      deps([[call()], text("The original task remains")])
    )
    assert.equal(await count(), 1)
    // Repeated calls in one turn reuse the same immutable assignment.
    const duplicate = await companionChat(
      { ownerId, agentId, text: "Write another brief" },
      deps([[call()], [call(true, "Changed goal")], text("Started once")])
    )
    assert.equal(await count(), 2)
    assert.equal(duplicate.replies.filter((m) => m.kind === "errand_proposal").length, 1)
    // Concurrent web retries are serialized before either can insert a second source message.
    let release!: () => void, entered!: () => void
    const ready = new Promise<void>((resolve) => {
      entered = resolve
    })
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const model = script([text("ok")]),
      stream = model.doStream.bind(model)
    model.doStream = async (options) => {
      entered()
      await gate
      return stream(options)
    }
    const key = randomUUID()
    const running = companionChat(
      { ownerId, agentId, text: "hello", clientRequestId: key },
      { model, price: null }
    )
    await ready
    await assert.rejects(
      companionChat(
        { ownerId, agentId, text: "hello", clientRequestId: key },
        deps([text("unused")])
      ),
      { status: 409 }
    )
    release()
    await running
    assert.equal(
      Number(
        (
          await pool.query(
            "SELECT count(*) FROM companion_messages WHERE metadata->>'sourceKey'=$1",
            [`web:${key}`]
          )
        ).rows[0].count
      ),
      1
    )
    // An interrupted answer retains its real task; retry never repeats tool effects.
    let calls = 0
    const crashing = script([[call()]])
    const firstStream = crashing.doStream.bind(crashing)
    crashing.doStream = async (options) => {
      if (calls++) throw new Error("Reply interrupted")
      return firstStream(options)
    }
    const crashKey = randomUUID()
    await assert.rejects(
      companionChat(
        {
          ownerId,
          agentId,
          text: "Write before interruption",
          clientRequestId: crashKey,
        },
        { model: crashing, price: null }
      ),
      { status: 502 }
    )
    const afterCrash = await count()
    await assert.rejects(
      companionChat(
        {
          ownerId,
          agentId,
          text: "Write before interruption",
          clientRequestId: crashKey,
        },
        deps([text("unused")])
      ),
      { status: 409 }
    )
    assert.equal(await count(), afterCrash)
    assert.equal(afterCrash, 3)
    passed = true
    console.log(
      JSON.stringify(
        {
          passed,
          taskId,
          sourceMessageId: direct.user.id,
          taskCount: afterCrash,
          duplicateTasks: 0,
          checks: [
            "standard-and-full-prompts",
            "information-missing",
            "direct-admission",
            "source-context",
            "frozen-access",
            "replay",
            "ownership",
            "read-only-redo",
            "repeated-tool",
            "concurrent-request",
            "interrupted-reply",
          ],
        },
        null,
        2
      )
    )
  } finally {
    await closeDurableClient()
    await pool.end()
  }
} finally {
  if (passed) await admin.query(`DROP DATABASE "${database}" WITH (FORCE)`)
  await admin.end()
}
