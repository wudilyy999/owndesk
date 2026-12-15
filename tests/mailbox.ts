import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { env } from "@/lib/env"
import { pool } from "@/db"
import { encryptSecret } from "@/lib/secrets"
import { saveConnection, discoverConnection } from "@/lib/connections"
import { saveRoutine } from "@/lib/routines"
import { stageMailboxRoutines } from "@/lib/routine-events"
import { googleDrafts } from "@/lib/library-google"
assert.equal(new URL(env.DATABASE_URL).pathname, "/library_probe")
const {
  rows: [{ user_id: owner }],
} = await pool.query("SELECT user_id FROM owners")
const agent = randomUUID(),
  restore = globalThis.fetch
const conn = await saveConnection(owner, {
  name: "Inbox",
  enabled: true,
  config: { kind: "google", clientId: "test", clientSecret: "test" },
})
try {
  await pool.query(
    "INSERT INTO agents(id,name,role,glyph,model,created_at,updated_at) VALUES($1,'Inbox test','Assistant','T','custom/test',now(),now())",
    [agent]
  )
  await discoverConnection(owner, conn.id)
  await pool.query("UPDATE app_connections SET tokens_cipher=$2 WHERE id=$1", [
    conn.id,
    encryptSecret(
      JSON.stringify({ access_token: "fixture", expiresAt: Date.now() + 3600000 }),
      "connection:" + env.INSTALL_ID + ":" + conn.id + ":tokens"
    ),
  ])
  const address = "helper@example.test",
    sender = "me@example.test"
  let account = address,
    revision = "250",
    newId = "letter",
    outage = false
  globalThis.fetch = async (input) => {
    const url = new URL(String(input)),
      part = url.pathname.split("/").at(-1)!
    assert.equal(url.hostname, "gmail.googleapis.com")
    if (part === "profile")
      return Response.json({ emailAddress: account, historyId: revision })
    if (part === "history") {
      if (outage) return new Response(null, { status: 503 })
      if (url.searchParams.get("startHistoryId") === revision)
        return Response.json({ historyId: revision })
      const next = url.searchParams.has("pageToken")
      return Response.json({
        historyId: revision,
        nextPageToken: next ? undefined : "more",
        history: [
          {
            messagesAdded: (next
              ? [newId]
              : ["foreign", "sent", "deleted", "unverified", newId]
            ).map((id) => ({ message: { id } })),
          },
        ],
      })
    }
    if (part === "deleted") return new Response(null, { status: 404 })
    if (part === "messages") return Response.json({ messages: [{ id: newId }] })
    return Response.json({
      id: part,
      labelIds: part === "sent" ? ["SENT", "INBOX"] : ["INBOX"],
      threadId: "thread",
      payload: {
        headers: [
          {
            name: "Authentication-Results",
            value:
              part === "unverified"
                ? "mx.google.com; dmarc=fail header.from=example.test"
                : "mx.google.com; dmarc=pass header.from=example.test",
          },
          {
            name: "From",
            value: part === "foreign" ? "someone@example.test" : "Owner <" + sender + ">",
          },
          { name: "subject", value: "Invoice" },
        ],
        parts: [
          {
            mimeType: "text/plain",
            body: { data: Buffer.from("Invoice attached").toString("base64url") },
          },
          { filename: "amount.csv", body: { attachmentId: "csv", size: 987 } },
        ],
      },
    })
  }
  const [draft] = await googleDrafts(owner, conn.id, "mail", "")
  assert.equal(draft.files?.[0].name, "amount.csv")
  const trigger = { kind: "mailbox" as const, connection: conn.id, address, sender }
  const input = {
    name: "Forwarded mail",
    prompt: "Review the forwarded invoice",
    eventTrigger: trigger,
    agentId: agent,
    schedule: { kind: "daily" as const, time: "09:00" },
    enabled: true,
    timeZone: "UTC",
  }
  await assert.rejects(
    saveRoutine({
      ...input,
      eventTrigger: { ...trigger, address: "wrong@example.test" },
    }),
    /账号不符/
  )
  const r = await saveRoutine(input)
  const at = Date.now() + 1000
  assert.equal(await stageMailboxRoutines(new Date(at)), 0)
  revision = "251"
  const counts = await Promise.all([
    stageMailboxRoutines(new Date(at + 150000)),
    stageMailboxRoutines(new Date(at + 150000)),
  ])
  assert.equal(counts[0] + counts[1], 1)
  revision = "260"
  newId = "next"
  outage = true
  assert.equal(await stageMailboxRoutines(new Date(at + 300000)), 0)
  const { activityFor } = await import("@/lib/activity")
  assert(
    (await activityFor(owner, new Date(at + 300000), "decide")).decide.some(
      (item) => item.href === "/routines#routine-" + r.id
    )
  )
  outage = false
  account = "unrelated@example.test"
  assert.equal(await stageMailboxRoutines(new Date(at + 450000)), 0)
  account = address
  assert.equal(await stageMailboxRoutines(new Date(at + 600000)), 1)
  const result = await pool.query(
    "SELECT snapshot,status FROM routine_runs WHERE routine_id=$1 ORDER BY started_at",
    [r.id]
  )
  assert.equal(result.rowCount, 2)
  assert.deepEqual(
    result.rows.map((v) => v.snapshot.eventData.id),
    ["letter", "next"]
  )
  assert.equal(result.rows[0].snapshot.eventData.attachments[0].name, "amount.csv")
  assert(result.rows.every((v) => v.status === "queued"))
  console.log(
    "PASS: mailbox identity, no old mail, forwarded sender and attachment, paginated duplicates, concurrent polling, gap recovery and account change"
  )
} finally {
  globalThis.fetch = restore
  await pool.query("DELETE FROM agents WHERE id=$1", [agent])
  await pool.query("DELETE FROM app_connections WHERE id=$1", [conn.id])
  await pool.end()
}
