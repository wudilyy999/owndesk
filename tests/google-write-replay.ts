// A real task, authorization, connection adapter and action ledger. Only the
// workstation health response and Google's transport are supplied by the test.
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { mock } from "node:test"
import { eq } from "drizzle-orm"
import { pool, db } from "@/db"
import { tasks } from "@/db/schema"
import { env } from "@/lib/env"
import { encryptSecret } from "@/lib/secrets"
import { setSettings } from "@/lib/config"
import { closeDurableClient } from "@/lib/durable"
import * as docker from "@/lib/docker"

const address = new URL(env.DATABASE_URL)
assert.equal(address.pathname, "/library_probe")
assert.equal(address.hostname, "127.0.0.1")
const keys = ["provider.custom.apiKey", "provider.custom.baseUrl"] as const
assert.equal(
  (await pool.query("SELECT 1 FROM settings WHERE key=ANY($1::text[])", [keys])).rowCount,
  0
)
assert.equal(
  (await pool.query("SELECT 1 FROM app_connections WHERE enabled")).rowCount,
  0
)
const owner = (await pool.query("SELECT user_id FROM owners")).rows[0].user_id as string
const agent = randomUUID(),
  container = "google-test-" + agent
const workstation = {
  cache: true,
  exports: {
    ...docker,
    async docker(args: string[]) {
      assert.deepEqual(args, [
        "exec",
        container,
        "curl",
        "-fsS",
        "http://127.0.0.1:6079/health",
      ])
      return {
        stdout: Buffer.from(
          JSON.stringify({
            ready: true,
            protocolVersion: 6,
            mode: "agent",
            epoch: 4,
            bootId: "google-test",
            active: 0,
            shellUsed: false,
          })
        ),
      }
    },
  },
}
const health = mock.module(new URL("../lib/docker.ts", import.meta.url), workstation)
const {
  saveConnection,
  discoverConnection,
  connectionSnapshot,
  validateConnectionArguments,
} = await import("@/lib/connections")
const { submitTask } = await import("@/lib/tasks")
const { executeConnectionTool } = await import("@/worker/connections")
const { resolveRequest } = await import("@/worker/runtime")
const original = globalThis.fetch
const conn = await saveConnection(owner, {
  name: "Google test",
  enabled: true,
  config: { kind: "google", clientId: "test", clientSecret: "test" },
})
const event = {
  summary: "Review",
  start: { date: "2031-04-02" },
  end: { date: "2031-04-03" },
  recurrence: ["RRULE:FREQ=WEEKLY"],
}
const cases = [
  {
    tool: "email_draft",
    path: "gmail.googleapis.com/gmail/v1/users/me/drafts",
    args: { to: ["reader@example.test"], subject: "Quote", body: "For review only" },
  },
  {
    tool: "calendar_create",
    path: "www.googleapis.com/calendar/v3/calendars/primary/events",
    args: { event },
  },
]
try {
  await setSettings([
    { key: keys[0], value: randomUUID() },
    { key: keys[1], value: "http://127.0.0.1:1/v1" },
  ])
  await pool.query(
    "INSERT INTO agents(id,name,role,glyph,model,created_at,updated_at) VALUES($1,'Google test','Assistant','T','custom/test',now(),now())",
    [agent]
  )
  const { tools } = await discoverConnection(owner, conn.id)
  const create = tools.find((t) => t.name === "calendar_create")!
  validateConnectionArguments(create, { event })
  assert.throws(() => validateConnectionArguments(create, {}))
  assert.throws(() => validateConnectionArguments(create, { event, unknown: true }))
  validateConnectionArguments(
    tools.find((t) => t.name === "email_list")!,
    {}
  )
  // Persist the old catalog form and omit a tool this account never enabled.
  const old = tools
    .filter((t) => t.name !== "email_send")
    .map((t) =>
      t.name === create.name
        ? { ...t, inputSchema: { ...t.inputSchema, required: ["event", "calendarId"] } }
        : t
    )
  await pool.query("UPDATE app_connections SET tools=$2 WHERE id=$1", [
    conn.id,
    JSON.stringify(old),
  ])
  const [existing] = await connectionSnapshot(owner)
  assert(!existing.tools.some((t) => t.name === "email_send"))
  validateConnectionArguments(
    existing.tools.find((t) => t.name === create.name)!,
    { event }
  )
  await pool.query("UPDATE app_connections SET tokens_cipher=$2 WHERE id=$1", [
    conn.id,
    encryptSecret(
      JSON.stringify({ access_token: "fixture", expiresAt: Date.now() + 3600000 }),
      "connection:" + env.INSTALL_ID + ":" + conn.id + ":tokens"
    ),
  ])
  for (const { tool, path, args } of cases)
    for (const lost of [false, true]) {
      const { taskId } = await submitTask(owner, "web", {
        clientRequestId: randomUUID(),
        agentId: agent,
        goal: "Exercise " + tool,
        workstationAccess: "unattended",
        completionContract: { requireHumanReview: false },
        budget: {},
      })
      const [task] = await db
        .update(tasks)
        .set({ status: "running" })
        .where(eq(tasks.id, taskId))
        .returning()
      await pool.query(
        `INSERT INTO workstation_control(agent_id,container_name,connection_secret,mode,epoch,boot_id,active_task_id,active_segment,updated_at)
 VALUES($1,$2,'unused','agent',4,'google-test',$3,1,now()) ON CONFLICT(agent_id) DO UPDATE SET active_task_id=$3`,
        [agent, container, taskId]
      )
      const posts: { path: string; method?: string; body: string }[] = []
      const externalId = randomUUID()
      globalThis.fetch = async (input, init) => {
        const url = new URL(String(input))
        posts.push({
          path: url.hostname + url.pathname,
          method: init?.method,
          body: String(init?.body),
        })
        if (lost) throw new Error("Response lost after provider accepted write")
        return Response.json({ id: externalId })
      }
      const input = { connectionId: conn.id, tool, args }
      const run = () => executeConnectionTool(task, 1, 1, input, 4)
      const grant = await run()
      assert(grant.requestId)
      assert.equal(grant.output.waitingForOwner, false)
      assert.equal(posts.length, 0)
      const reply = await resolveRequest(taskId, grant.requestId, {
        requestId: grant.requestId,
        actor: "full_access",
        decision: "approve",
      })
      assert(reply.connectionApproved)
      const first = await run()
      const replay = await run()
      assert.equal(posts.length, 1)
      assert.equal(posts[0].path, path)
      assert.equal(posts[0].method, "POST")
      const body = JSON.parse(posts[0].body)
      if (tool === "calendar_create") assert.deepEqual(body, event)
      else
        assert.match(
          Buffer.from(body.message.raw, "base64url").toString(),
          /To: reader@example.test/
        )
      const { rows } = await pool.query(
        "SELECT a.status,a.receipt,b.status AS attempt,t.status AS task FROM task_actions a JOIN task_action_attempts b USING(task_id,segment_no,action_no) JOIN tasks t ON t.id=a.task_id WHERE a.task_id=$1",
        [taskId]
      )
      assert.equal(rows.length, 1)
      assert.equal(rows[0].status, lost ? "unknown" : "succeeded")
      assert.equal(rows[0].attempt, rows[0].status)
      const reviews = await pool.query(
        "SELECT id FROM task_requests WHERE task_id=$1 AND kind='review' AND status='pending'",
        [taskId]
      )
      if (lost) {
        assert.equal(rows[0].task, "needs_review")
        assert.equal(reviews.rowCount, 1)
        assert.equal(first.needsReview, reviews.rows[0].id)
        assert.equal(replay.needsReview, first.needsReview)
      } else {
        assert.equal(reviews.rowCount, 0)
        assert.equal(first.output.id, externalId)
        assert.deepEqual(first, rows[0].receipt)
        assert.deepEqual(replay, first)
      }
      console.log(
        "PASS:",
        tool,
        taskId,
        "one provider POST, one attempt; replay reused",
        lost ? "pending review" : "stored receipt"
      )
    }
} finally {
  globalThis.fetch = original
  health.restore()
  await closeDurableClient()
  await setSettings(keys.map((key) => ({ key, value: null })))
  await pool.query("DELETE FROM workstation_control WHERE agent_id=$1", [agent])
  await pool.query(
    "DELETE FROM dbos.workflow_status WHERE workflow_uuid IN (SELECT id||':1' FROM tasks WHERE agent_id=$1)",
    [agent]
  )
  await pool.query("DELETE FROM tasks WHERE agent_id=$1", [agent])
  await pool.query("DELETE FROM threads WHERE agent_id=$1", [agent])
  await pool.query("DELETE FROM agents WHERE id=$1", [agent])
  await pool.query("DELETE FROM app_connections WHERE id=$1", [conn.id])
  await pool.end()
}
