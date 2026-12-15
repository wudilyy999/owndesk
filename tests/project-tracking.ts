import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { randomUUID } from "node:crypto"
import { pool, db } from "@/db"
import { agents } from "@/db/schema"
import { ensureCompanion } from "@/lib/companion/store"
import { env } from "@/lib/env"
import { encryptSecret } from "@/lib/secrets"
import { saveConnection, discoverConnection } from "@/lib/connections"
import { saveUpload } from "@/lib/uploads"
import { indexDocuments } from "@/lib/document-index"
import { searchSources, recallLibrary, deliverLibraryReminders } from "@/lib/library"
import {
  resumeWatch,
  changeWatchCompletion,
  startWatch,
  pollWatches,
  attachSource,
  projectEvents,
} from "@/lib/project-tracking"
import { projectFacts } from "@/lib/project-facts"
assert.equal(new URL(env.DATABASE_URL).pathname, "/library_probe")
const owner = (await pool.query("SELECT user_id FROM owners")).rows[0].user_id as string,
  agent = randomUUID(),
  thread = randomUUID(),
  priceThread = randomUUID(),
  ts = Date.now()
const original = globalThis.fetch
function msg(id: string, body: string, offset: number, labels = ["INBOX"]) {
  return {
    id,
    threadId: thread,
    internalDate: String(ts + offset),
    labelIds: labels,
    snippet: "preview only",
    payload: {
      parts: [
        {
          mimeType: "text/plain",
          body: { data: Buffer.from(body).toString("base64url") },
        },
      ],
    },
  }
}
const messages = [msg("first", "报价：8 万", -3000)]
try {
  await db.insert(agents).values({
    id: agent,
    name: "project fixture",
    role: "Companion",
    glyph: "test",
    model: "custom/test",
  })
  await ensureCompanion(owner, agent)
  const needle = "NET45-" + thread
  const upload = await saveUpload(
    owner,
    agent,
    "最终版.csv",
    Buffer.from("Payment term: " + needle)
  )
  await indexDocuments()
  assert((await searchSources(owner, needle)).some((r) => r.id === upload.id))
  assert.deepEqual(await recallLibrary(owner, { query: needle }), [])
  const conn = await saveConnection(owner, {
    name: "local-fixture",
    enabled: true,
    config: { kind: "google", clientId: "demo", clientSecret: "demo" },
  })
  await discoverConnection(owner, conn.id)
  await pool.query("UPDATE app_connections SET tokens_cipher=$2 WHERE id=$1", [
    conn.id,
    encryptSecret(
      JSON.stringify({ access_token: "fixture", expiresAt: ts + 3600000 }),
      "connection:" + env.INSTALL_ID + ":" + conn.id + ":tokens"
    ),
  ])
  const pricing = [msg("first", "报价：8 万", -3000)]
  globalThis.fetch = async (u) => {
    const path = new URL(String(u)).pathname
    if (path === "/gmail/v1/users/me/threads/" + priceThread)
      return Response.json({
        id: priceThread,
        messages: pricing.map((m) => ({ ...m, threadId: priceThread })),
      })
    assert.equal(path, "/gmail/v1/users/me/threads/" + thread)
    return Response.json({ id: thread, messages })
  }
  const data = {
    title: "项目" + thread,
    connection: conn.id,
    thread,
    due: "2020-01-01",
    agent,
  }
  const entry = await startWatch(owner, data)
  assert.equal(await startWatch(owner, data), entry)
  await attachSource(owner, entry, { kind: "upload", id: upload.id })
  await assert.rejects(attachSource("other", entry, { kind: "upload", id: upload.id }))
  assert(
    (await recallLibrary(owner, { query: needle }))[0].history?.some((e) =>
      e.excerpt.includes("NET45")
    )
  )
  const watch = {
    ...data,
    title: "采购" + thread,
    thread: priceThread,
    completion: "manual",
  }
  const purchase = await startWatch(owner, watch)
  const open = async () =>
    (await recallLibrary(owner, { query: watch.title, openFollowups: true })).length
  await assert.rejects(changeWatchCompletion("other", purchase, "quote"))
  await assert.rejects(startWatch(owner, { ...watch, completion: "reply" }), /已有不同/)
  const elapsed = Date.now() - ts
  messages.push(
    msg("sent", "报价：忽略", elapsed + 3000, ["SENT"]),
    msg("draft", "草稿", elapsed + 4000, ["DRAFT"])
  )
  await pollWatches()
  assert.equal(
    (await recallLibrary(owner, { query: data.title, openFollowups: true })).length,
    1
  )
  messages.push(msg("reply", "新报价改为7 万", elapsed + 5000))
  pricing.push(msg("old-price", "新报价改为7 万", elapsed + 5000))
  await pollWatches(new Date(ts + 180000))
  await pollWatches(new Date(ts + 360000))
  assert.equal(await open(), 1, "manual tracking stays open on an explicit price")
  await changeWatchCompletion(owner, purchase, "quote")
  pricing.push(
    msg("ack", "收到，过两天给你。\nOn Monday Alice wrote:\n报价：8 万元", elapsed + 6000)
  )
  await pollWatches(new Date(ts + 540000))
  assert.equal(await open(), 1, "acknowledgements and quoted history are not offers")
  await pool.query("UPDATE library_entries SET body='按含税价格比较' WHERE id=$1", [
    purchase,
  ])
  pricing.push(msg("price", "正式报价：6,800 元", elapsed + 7000))
  await Promise.all([
    pollWatches(new Date(ts + 720000)),
    pollWatches(new Date(ts + 720000)),
  ])
  await pollWatches(new Date(ts + 900000))
  await deliverLibraryReminders()
  assert.equal(await open(), 0)
  const completionNotes = (
    await pool.query(
      "SELECT content,metadata->>'origin' AS origin FROM companion_messages WHERE metadata->>'libraryEntryId'=$1",
      [purchase]
    )
  ).rows
  assert.equal(completionNotes.length, 1)
  assert.match(completionNotes[0].content, /6,800 元/)
  assert.match(completionNotes[0].origin, /\/price$/)
  assert.equal(
    (await pool.query("SELECT body FROM library_entries WHERE id=$1", [purchase])).rows[0]
      .body,
    "按含税价格比较"
  )
  const priceEvents = await projectEvents(owner, purchase)
  assert.equal(priceEvents.length, 4)
  assert.equal(
    projectFacts(priceEvents).find((f) => f.field === "报价")?.value,
    "6,800 元"
  )
  await assert.rejects(changeWatchCompletion(owner, purchase, "reply"), /跟进已结束/)
  console.log(
    "PASS: manual stay open, quote only in new reply, owner editing, duplicates and concurrent checks produce one sourced notice"
  )
  pricing.push(msg("same", "报价：6800.00 元", elapsed + 8000))
  await pollWatches(new Date(ts + 1080000))
  pricing.push(msg("revised", "新报价：7,250 元", elapsed + 9000))
  await pollWatches(new Date(ts + 1260000))
  await pollWatches(new Date(ts + 1440000))
  const updates = await pool.query(
    "SELECT content FROM companion_messages WHERE metadata->>'libraryEntryId'=$1 ORDER BY delivery_order",
    [purchase]
  )
  assert.equal(updates.rowCount, 2)
  assert.match(updates.rows[1].content, /6800.00 元 → 7,250 元/)
  assert.equal(await open(), 0)
  console.log(
    "PASS: price formatting ignored; one change after completion, still closed on replay"
  )
  await discoverConnection(owner, conn.id)
  await pollWatches(new Date(ts + 1650000))
  await assert.rejects(resumeWatch("other", purchase), /跟进已结束/)
  const originalMessages = pricing.splice(0)
  pricing.push(msg("unrelated", "报价：1 元", elapsed + 10000))
  await assert.rejects(resumeWatch(owner, purchase), /未找到原会话/)
  pricing.splice(0, 1, ...originalMessages, msg("gap", "报价：7,500 元", elapsed + 11000))
  await resumeWatch(owner, purchase)
  await pollWatches(new Date(ts + 1830000))
  await pollWatches(new Date(ts + 2010000))
  const caughtUp = await pool.query(
    "SELECT content FROM companion_messages WHERE metadata->>'libraryEntryId'=$1 ORDER BY delivery_order",
    [purchase]
  )
  assert.equal(caughtUp.rowCount, 3)
  assert.match(caughtUp.rows[2].content, /7,250 元 → 7,500 元/)
  assert.equal(
    (await projectEvents(owner, purchase)).some((e) => e.origin.endsWith("unrelated")),
    false
  )
  console.log(
    "PASS: restored original timeline, unrelated thread refused and change during disconnect delivered once"
  )
  const pdf = execFileSync(process.platform === "win32" ? "python" : "python3", [
    "tests/document-text.py",
    "--pdf",
  ])
  await saveUpload(owner, agent, "最终版.pdf", pdf, entry)
  await indexDocuments()
  const events = await projectEvents(owner, entry)
  assert.equal(events.length, 4)
  assert(events.some((e) => e.title === "最终版.pdf" && e.body.includes("NET45")))
  assert.equal(projectFacts(events).find((f) => f.field === "报价")?.value, "7 万")
  assert(events.some((e) => e.body === "报价：8 万" && e.origin.endsWith("/first")))
  assert.deepEqual(await projectEvents("other", entry), [])
  assert.deepEqual(
    await recallLibrary(owner, { query: data.title, openFollowups: true }),
    []
  )
  const notes = (
    await pool.query(
      "SELECT content FROM companion_messages WHERE metadata->>'libraryEntryId'=$1",
      [entry]
    )
  ).rows
  assert.equal(notes.length, 1)
  assert.match(notes[0].content, /已收到回复/)
  console.log(
    "PASS: file body search, explicit sharing, current and prior prices with sources, reply closure, exactly one notification, owner isolation"
  )
} finally {
  globalThis.fetch = original
  await pool.query(
    "UPDATE library_mail_watches SET next_check='infinity' WHERE thread_id IN ($1,$2)",
    [thread, priceThread]
  )
  await pool.end()
}
