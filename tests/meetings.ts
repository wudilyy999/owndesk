import assert from "node:assert/strict"
import { chromium } from "playwright"
import { randomUUID } from "node:crypto"
import { pool } from "@/db"
import { env } from "@/lib/env"
import { saveEntry } from "@/lib/library"
import { saveConnection, discoverConnection, connectionRow } from "@/lib/connections"
import { encryptSecret } from "@/lib/secrets"
import { addAction, briefing, calendarFile, syncMeetingCalendar } from "@/lib/meetings"
assert.equal(new URL(env.DATABASE_URL).pathname, "/team_probe")
assert.equal(new URL(env.APP_URL).hostname, "127.0.0.1")
const password = process.env.LIBRARY_TEST_PASS
assert(password)
const {
  rows: [{ user_id: owner }],
} = await pool.query("SELECT user_id FROM owners")
const scope = randomUUID().slice(0, 8),
  title = "确认含运费价格 " + scope
const note = await saveEntry(owner, {
  title: "供应商会议 " + scope,
  kind: "note",
  body: "议题：" + title + "\n已收货",
})
const input = {
  meetingId: note.id,
  title,
  assignee: "Alex",
  due: "2028-02-29",
  evidence: "折扣；运费+包装。".repeat(14) + "\nAlex, 12; ok",
}
const browser = await chromium.launch(),
  restore = globalThis.fetch
const conn = await saveConnection(owner, {
  name: "Demo Calendar",
  enabled: true,
  config: { kind: "google", clientId: "test", clientSecret: "test" },
})
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  page.setDefaultTimeout(15000)
  await page.goto(env.APP_URL + "/login")
  await page.locator("input[name=email]").fill("reader@example.test")
  await page.locator("input[type=password]").fill(password)
  await page.getByRole("button", { name: "登录", exact: true }).click()
  await page.waitForURL((u) => u.pathname !== "/login")
  await page.goto(env.APP_URL + "/library?entry=" + note.id)
  await page.getByRole("link", { name: "会议准备与跟进" }).click()
  await page.getByRole("link", { name: "转为行动项" }).click()
  await page.waitForURL((u) => u.searchParams.get("point") === "0")
  assert(
    (await page.locator("[name=evidence]").inputValue()).includes(
      "/library?entry=" + note.id
    )
  )
  for (const key of ["title", "assignee", "due", "evidence"] as const)
    await page.locator("[name=" + key + "]").fill(input[key])
  await page.getByRole("button", { name: "保存会后跟进" }).click()
  await page.getByRole("link", { name: "查看跟进" }).waitFor()
  const ids = await Promise.all([
    addAction(owner, input),
    addAction(owner, { ...input, assignee: "  alex " }),
  ])
  assert.equal(ids[0], ids[1])
  const id = ids[0],
    prepared = await briefing(owner, note.id)
  assert.equal(prepared.actions.length, 1)
  assert.equal(prepared.points.length, 1)
  const follow = prepared.actions[0].action.followupId
  assert.equal(
    (
      await pool.query(
        "SELECT 1 FROM library_entries WHERE owner_id=$1 AND title=$2 AND due_date=$3",
        [owner, title, input.due]
      )
    ).rowCount,
    1
  )
  const ics = await page.request.get(env.APP_URL + "/api/meetings/" + id + "/calendar")
  assert.equal(ics.status(), 200)
  const content = await ics.text()
  assert.equal(content, await calendarFile(owner, id))
  assert.match(content, /DTSTART;VALUE=DATE:20280229/)
  assert.match(content, /DTEND;VALUE=DATE:20280301/)
  assert(content.split("\r\n").every((s) => Buffer.byteLength(s) <= 75))
  await assert.rejects(calendarFile("other", id), { status: 404 })
  await assert.rejects(addAction("other", input), { status: 404 })
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  console.log(
    "PASS: mobile agenda, source handoff, one follow-up " +
      follow +
      ", repeat/concurrent input, calendar UID, leap day, UTF-8 folding, owner scope"
  )
  await discoverConnection(owner, conn.id)
  await pool.query("UPDATE app_connections SET tokens_cipher=$2 WHERE id=$1", [
    conn.id,
    encryptSecret(
      JSON.stringify({ access_token: "fixture", expiresAt: Date.now() + 3600000 }),
      "connection:" + env.INSTALL_ID + ":" + conn.id + ":tokens"
    ),
  ])
  const { revision } = await connectionRow(owner, conn.id)
  let posts = 0,
    reads = 0,
    created: Record<string, unknown> | undefined
  globalThis.fetch = async (raw, opts) => {
    const url = new URL(String(raw))
    assert.equal(url.hostname, "www.googleapis.com")
    if (opts?.method === "POST") {
      posts++
      created = JSON.parse(String(opts.body))
      assert(!created!.attendees)
      assert.equal(url.searchParams.get("sendUpdates"), "none")
      throw new Error("Lost reply after insert")
    }
    reads++
    assert.equal(url.pathname.split("/").at(-1), id)
    return Response.json(created)
  }
  const sync = () => syncMeetingCalendar(owner, id, conn.id, revision)
  await assert.rejects(syncMeetingCalendar(owner, id, conn.id, revision - 1), {
    status: 409,
  })
  await assert.rejects(sync(), { status: 502 })
  assert.equal(
    (await briefing(owner, note.id)).actions[0].action.calendarStatus,
    "pending"
  )
  await assert.rejects(syncMeetingCalendar(owner, id, randomUUID(), revision), {
    status: 409,
  })
  assert.equal(await sync(), "saved")
  assert.equal(await sync(), "saved")
  assert.equal(posts, 1)
  assert.equal(reads, 1)
  const concurrent = await addAction(owner, { ...input, title: "repeat-" + scope })
  let writes = 0
  globalThis.fetch = async (raw, opts) => {
    const url = new URL(String(raw))
    assert.equal(url.hostname, "www.googleapis.com")
    if (opts?.method === "POST") {
      writes++
      const value = JSON.parse(String(opts.body))
      assert.equal(value.id, concurrent)
      return Response.json(value)
    }
    assert(url.pathname.endsWith(concurrent))
    return new Response(null, { status: 404 })
  }
  const together = await Promise.all(
    [0, 1].map(() => syncMeetingCalendar(owner, concurrent, conn.id, revision))
  )
  assert.equal(writes, 1)
  assert(together.includes("saved"))
  assert.equal(await syncMeetingCalendar(owner, concurrent, conn.id, revision), "saved")
  console.log("PASS: concurrent Google calendar submissions wrote one stable event")
  globalThis.fetch = restore
  await page
    .context()
    .addCookies([{ name: "owndesk-locale", value: "en", url: env.APP_URL }])
  await page.reload()
  await page.getByText("Added to Google Calendar").first().waitFor()
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  console.log(
    "PASS: controlled Google response dropped after create; 1 POST, 1 exact GET, receipt reused; English mobile calendar state"
  )
} finally {
  globalThis.fetch = restore
  await browser.close()
  await pool.query("DELETE FROM app_connections WHERE id=$1", [conn.id])
  await pool.query(
    "DELETE FROM library_entries WHERE id IN (SELECT followup_id FROM meeting_actions WHERE meeting_id=$1)",
    [note.id]
  )
  await pool.query("DELETE FROM library_entries WHERE id=$1", [note.id])
  await pool.end()
}
