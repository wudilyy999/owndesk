// Run against an empty, migrated task_team_probe. Only the loopback provider is contacted.
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { createServer } from "node:http"
import { once } from "node:events"
import { spawn } from "node:child_process"
import { setTimeout as delay } from "node:timers/promises"
import { createOpenAICompatible } from "@ai-sdk/openai-compatible"
import { eq } from "drizzle-orm"
import type { ModelMessage } from "ai"
import { pool, db } from "@/db"
import { tasks } from "@/db/schema"
import {
  taskChildTool,
  recoverTaskChildren,
  ownerChildControl,
} from "@/worker/task-children"
import { abortTaskActivity } from "@/worker/activity"
import { toolsForTask } from "@/lib/agent/tools"
import { setCustomPrice } from "@/lib/spend"
assert.equal(new URL(process.env.DATABASE_URL!).pathname, "/task_team_probe")
const history: ModelMessage[] = [
  {
    role: "tool",
    content: ["A", "B"].map((id) => ({
      type: "tool-result",
      toolCallId: id,
      toolName: "fs_read",
      output: { type: "text", value: "source-" + id },
    })),
  },
]
const getTask = async (id: string) =>
  (await db.select().from(tasks).where(eq(tasks.id, id)))[0]
function modelAt(url: string) {
  assert.equal(new URL(url).hostname, "127.0.0.1")
  return async () =>
    createOpenAICompatible({
      name: "local-test",
      baseURL: url,
      apiKey: "fixture",
    }).chatModel("fixture")
}
if (process.argv[2] === "--interrupted") {
  await taskChildTool(
    await getTask(process.argv[3]),
    1,
    9,
    "spawn_agent",
    { brief: "interrupt", receipts: [] },
    history,
    modelAt(process.argv[4])
  )
  await new Promise(() => {})
} else {
  const owner = randomUUID(),
    agent = randomUUID(),
    id = randomUUID(),
    spec = "custom/team-fixture"
  const requests: string[] = []
  const held = new Map<string, () => void>()
  const server = createServer((req, res) => {
    void (async () => {
      const body = []
      for await (const b of req) body.push(b)
      const m = JSON.parse(Buffer.concat(body).toString())
      assert(!m.tools?.length)
      const input = JSON.parse(m.messages.at(-1).content)
      for (const source of input.sources) {
        assert.equal(
          source.id,
          ["guide A", "fork A"].includes(input.brief) ? "A" : input.brief
        )
        if (["guide A", "fork A"].includes(input.brief)) {
          assert(!JSON.stringify(m.messages).includes("source-B"))
          assert(m.messages.some((msg: { content: string }) => msg.content === "A"))
          if (input.brief === "fork A")
            assert(!JSON.stringify(m.messages).includes("guide A"))
        }
        assert.equal(source.text, "source-" + source.id)
      }
      requests.push(input.brief)
      held.set(input.brief, () =>
        res.writeHead(200, { "content-type": "application/json" }).end(
          JSON.stringify({
            id: randomUUID(),
            object: "chat.completion",
            created: 1,
            model: "fixture",
            choices: [
              {
                index: 0,
                finish_reason: "stop",
                message: { role: "assistant", content: "Report " + input.brief },
              },
            ],
            usage: { prompt_tokens: 21, completion_tokens: 4, total_tokens: 25 },
          })
        )
      )
    })().catch(() => res.writeHead(500).end())
  })
  server.listen(0, "127.0.0.1")
  await once(server, "listening")
  const a = server.address()
  assert(a && typeof a === "object")
  const url = `http://127.0.0.1:${a.port}/v1`
  async function seen(key: string) {
    for (let n = 0; n < 200 && !held.has(key); n++) await delay(50)
    assert(held.has(key), key + " reached the provider")
  }
  try {
    await pool.query("INSERT INTO owners(id,user_id,created_at) VALUES(1,$1,now())", [
      owner,
    ])
    await pool.query(
      "INSERT INTO agents(id,name,role,glyph,model,created_at,updated_at) VALUES($1,'team','assistant','x',$2,now(),now())",
      [agent, spec]
    )
    await setCustomPrice(spec, { input: 1, output: 1 })
    await pool.query(
      `INSERT INTO tasks(id,owner_id,agent_id,source,request_key,request_payload,goal,status,completion_contract,config_snapshot,budget,created_at,updated_at) VALUES($1,$2,$3,'companion',$1,'{}','team','running','{}',$4,$5,now(),now())`,
      [
        id,
        owner,
        agent,
        JSON.stringify({ model: spec, runtime: "agent" }),
        JSON.stringify({ maxSteps: 12 }),
      ]
    )
    const task = await getTask(id)
    const call = (action: number, name: string, input: Record<string, unknown>) =>
      taskChildTool(task, 1, action, name, input, history, modelAt(url))
    assert("spawn_agent" in toolsForTask(task.configSnapshot))
    for (const config of [
      { lifeSession: {} },
      { workflowCompilation: {} },
      { manualCompilation: {} },
      { workstationChannel: "desktop" as const },
      { workflowExecution: {} },
    ])
      assert(!("spawn_agent" in toolsForTask(config)))
    await pool.query(
      "INSERT INTO settings(key,value,updated_at) VALUES('usage.monthlyBudget','0',now())"
    )
    assert("error" in (await call(16, "spawn_agent", { brief: "monthly cap" })))
    await pool.query("UPDATE settings SET value='' WHERE key='usage.monthlyBudget'")
    const one = await call(1, "spawn_agent", { brief: "A", receipts: ["A"] }),
      two = await call(2, "spawn_agent", { brief: "B", receipts: ["B"] })
    await seen("A")
    await seen("B")
    assert.notEqual(one.id, two.id)
    assert.equal(
      (await call(1, "spawn_agent", { brief: "A", receipts: ["A"] })).id,
      one.id
    )
    assert.equal(requests.length, 2)
    const stranger = await taskChildTool(
      { ...task, id: randomUUID() },
      1,
      1,
      "wait_agent",
      one,
      [],
      modelAt(url)
    )
    assert("error" in stranger)
    await pool.query("UPDATE settings SET value='1' WHERE key='usage.monthlyBudget'")
    assert(
      "error" in (await call(17, "spawn_agent", { brief: "paid request in flight" }))
    )
    await pool.query("UPDATE settings SET value='' WHERE key='usage.monthlyBudget'")
    assert.equal((await call(3, "list_subagents", {})).children instanceof Array, true)
    assert("error" in (await call(4, "wait_agent", { id: randomUUID() })))
    held.get("B")!()
    const b = await call(5, "wait_agent", two)
    assert.equal(b.detail, "Report B")
    assert.equal(b.costMicros, "25")
    held.get("A")!()
    assert.equal((await call(6, "wait_agent", one)).detail, "Report A")
    assert(
      "error" in
        (await call(7, "spawn_agent", { brief: "denied", receipts: ["not-here"] }))
    )
    await pool.query(
      `UPDATE tasks SET budget='{"maxSteps":12,"maxCostMicros":50}' WHERE id=$1`,
      [id]
    )
    assert("error" in (await call(18, "spawn_agent", { brief: "task cost cap" })))
    await pool.query(`UPDATE tasks SET budget='{"maxSteps":12}' WHERE id=$1`, [id])
    const cmd = (action: string, target: unknown, text = "", req = randomUUID()) =>
      ownerChildControl(
        owner,
        { taskId: id, id: target, action, text, requestId: req },
        modelAt(url)
      )
    const req = randomUUID()
    const follow = (await cmd("guide", one.id, "guide A", req)) as { id: string }
    await seen("guide A")
    assert.equal(
      ((await cmd("guide", one.id, "guide A", req)) as { id: string }).id,
      follow.id
    )
    const fork = (await cmd("fork", one.id, "fork A")) as { id: string }
    await seen("fork A")
    held.get("fork A")!()
    held.get("guide A")!()
    assert.equal((await call(22, "wait_agent", one)).detail, "Report guide A")
    assert.equal((await call(23, "wait_agent", fork)).detail, "Report fork A")
    assert.equal((await call(24, "wait_agent", two)).detail, "Report B")
    await cmd("select", fork.id)
    assert(
      (
        await pool.query(
          "SELECT payload->>'text' AS text FROM task_events WHERE task_id=$1 AND type='owner_supplement'",
          [id]
        )
      ).rows[0].text.includes("Report fork A")
    )
    await assert.rejects(
      ownerChildControl("outsider", {
        taskId: id,
        id: one.id,
        action: "cancel",
        requestId: randomUUID(),
      })
    )
    const c = await call(8, "spawn_agent", { brief: "cancel" })
    await seen("cancel")
    const waiter = call(8, "wait_agent", c)
    const liveGuide = (await cmd("guide", c.id, "interruptible follow-up")) as {
      id: string
    }
    await seen("interruptible follow-up")
    await cmd("cancel", liveGuide.id)
    assert.equal((await waiter).id, liveGuide.id)
    assert.equal((await call(8, "close_agent", liveGuide)).status, "cancelled")
    const killed = spawn(
      process.execPath,
      ["--import", "tsx", "tests/task-team.ts", "--interrupted", id, url],
      { stdio: "inherit" }
    )
    try {
      await seen("interrupt")
    } finally {
      const exit = once(killed, "exit")
      killed.kill("SIGKILL")
      await exit
    }
    await recoverTaskChildren()
    const replay = await call(9, "spawn_agent", { brief: "interrupt" })
    assert.equal((await call(10, "wait_agent", replay)).status, "interrupted")
    assert.equal(requests.filter((x) => x === "interrupt").length, 1)
    assert.equal((await call(11, "wait_agent", one)).detail, "Report guide A")
    const stopped = await call(12, "spawn_agent", { brief: "parent stops" })
    await seen("parent stops")
    await pool.query("UPDATE tasks SET cancel_requested_at=now() WHERE id=$1", [id])
    abortTaskActivity(id)
    assert.equal((await call(13, "wait_agent", stopped)).status, "cancelled")
    assert("error" in (await call(14, "spawn_agent", { brief: "too late" })))
    await pool.query(
      `UPDATE tasks SET cancel_requested_at=NULL,budget='{"maxSteps":2}' WHERE id=$1`,
      [id]
    )
    assert("error" in (await call(15, "spawn_agent", { brief: "over budget" })))
    assert.equal(
      (
        await pool.query(
          "SELECT count(*)::int AS n FROM task_model_attempts WHERE task_id=$1",
          [id]
        )
      ).rows[0].n,
      8
    )
    console.log(
      "PASS: concurrent independent scopes, isolated inputs, replay, targeted wait/close, cost, actual process loss, parent cancellation and step budget; eight local provider requests; owner guidance, branch choice, ordered scoped conversation."
    )
  } finally {
    server.closeAllConnections()
    server.close()
    await pool.end()
  }
}
