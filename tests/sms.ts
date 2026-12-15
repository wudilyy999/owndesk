import { randomUUID, createHmac } from "node:crypto"
import { chromium } from "playwright"
import { MockLanguageModelV3 } from "ai/test"
import assert from "node:assert/strict"
import { pool } from "@/db"
import { env } from "@/lib/env"
import { channelAction, channelStatus } from "@/lib/channels/manage"
import { smsCallback } from "@/lib/channels/sms"
import { processPendingInbound, deliverOutbox } from "@/lib/channels/hub"
import { ensureCompanion } from "@/lib/companion/store"
assert.equal(new URL(env.DATABASE_URL).pathname, "/team_probe")
assert.equal(new URL(env.APP_URL).hostname, "127.0.0.1")
const password = process.env.LIBRARY_TEST_PASS
assert(password)
assert.equal(
  (await pool.query("SELECT 1 FROM settings WHERE key='sms.account'")).rowCount,
  0
)
const {
  rows: [{ user_id: owner }],
} = await pool.query("SELECT user_id FROM owners")
const {
  rows: [{ id: agent }],
} = await pool.query("SELECT id FROM agents ORDER BY created_at,id LIMIT 1")
await ensureCompanion(owner, agent)
const restore = globalThis.fetch,
  browser = await chromium.launch()
const code = () => randomUUID().replaceAll("-", "")
const cfg = {
  account: "AC" + code(),
  token: code(),
  line: "+12025550101",
  peer: "+12025550102",
}
const sid = "SM" + code(),
  received = "SM" + code(),
  stale = "SM" + code()
const payload = {
  AccountSid: cfg.account,
  From: cfg.peer,
  To: cfg.line,
  Body: "Morning",
  MessageSid: received,
}
async function webhook(url: string, fields: Record<string, string>, valid = true) {
  assert.equal(new URL(url).origin, new URL(env.APP_URL).origin)
  const input =
    url +
    Object.keys(fields)
      .sort()
      .map((k) => k + fields[k])
      .join("")
  const sign = createHmac("sha1", valid ? cfg.token : code())
    .update(input)
    .digest("base64")
  return restore(url, {
    method: "POST",
    headers: { "X-Twilio-Signature": sign },
    body: new URLSearchParams(fields),
  })
}
try {
  const price = {
    kind: "priced",
    source: "custom",
    price: { input: 1, output: 4 },
  } as const
  const prompts: string[] = []
  const model = (replies: string[]) => {
    let call = 0
    const mock = new MockLanguageModelV3({
      doStream: async (options) => {
        prompts.push(String(options.prompt[0].content))
        const value = replies[Math.min(call++, replies.length - 1)]
        return {
          stream: new ReadableStream({
            start(controller) {
              controller.enqueue({ type: "stream-start", warnings: [] })
              controller.enqueue({ type: "text-start", id: "t" })
              controller.enqueue({ type: "text-delta", id: "t", delta: value })
              controller.enqueue({ type: "text-end", id: "t" })
              controller.enqueue({
                type: "finish",
                finishReason: { unified: "stop", raw: undefined },
                usage: {
                  inputTokens: { total: 100, noCache: 100, cacheRead: 0, cacheWrite: 0 },
                  outputTokens: { total: 20, text: 20, reasoning: 0 },
                },
              })
              controller.close()
            },
          }),
        }
      },
    })
    return { model: mock, price }
  }
  let sends = 0,
    callback = "",
    lose = false,
    throttle = false
  globalThis.fetch = async (url, opts) => {
    const endpoint = new URL(String(url))
    assert.equal(endpoint.hostname, "api.twilio.com")
    if (endpoint.pathname.endsWith("IncomingPhoneNumbers.json"))
      return Response.json({
        incoming_phone_numbers: [{ phone_number: cfg.line, capabilities: { sms: true } }],
      })
    assert(endpoint.pathname.endsWith("Messages.json"))
    const data = new URLSearchParams(String(opts?.body))
    assert.equal(data.get("From"), cfg.line)
    assert.equal(data.get("To"), cfg.peer)
    sends++
    callback = data.get("StatusCallback")!
    if (lose) throw new Error("simulated lost response")
    if (throttle) return new Response(null, { status: 429 })
    return Response.json({ sid, status: "queued" })
  }
  const bind = () => channelAction(owner, agent, { action: "sms-link", values: cfg })
  await bind()
  assert(
    !(
      await pool.query("SELECT value FROM settings WHERE key='sms.account'")
    ).rows[0].value.includes(cfg.token)
  )
  const status = await channelStatus(owner, agent)
  assert(
    status.channels.sms.linked &&
      !JSON.stringify(status).includes(cfg.peer) &&
      !JSON.stringify(status).includes(cfg.token)
  )
  assert.equal((await webhook(smsCallback, payload, false)).status, 403)
  assert.equal(
    (await webhook(smsCallback, { ...payload, From: "+12025550199" })).status,
    200
  )
  assert.equal(
    (await pool.query("SELECT id FROM channel_inbound WHERE event_key=$1", [received]))
      .rowCount,
    0
  )
  for (let i = 0; i < 2; i++)
    assert.equal((await webhook(smsCallback, payload)).status, 200)
  await processPendingInbound({ ...model(["Good morning"]), sleep: async () => {} })
  await deliverOutbox(new Date(Date.now() + 120000))
  assert.equal(prompts.length, 1)
  assert.equal(sends, 1)
  assert.equal((await channelStatus(owner, agent)).channels.sms.last, "sent")
  const receipt = {
    AccountSid: cfg.account,
    MessageSid: sid,
    MessageStatus: "delivered",
    From: cfg.line,
    To: cfg.peer,
  }
  assert.equal((await webhook(callback, receipt)).status, 200)
  assert.equal((await channelStatus(owner, agent)).channels.sms.last, "delivered")
  const insert = async () =>
    pool.query(
      "INSERT INTO channel_outbox(id,link_id,kind,text,created_at) SELECT $1,id,'reply','Fixture',clock_timestamp() FROM channel_links WHERE channel='sms'",
      [randomUUID()]
    )
  await insert()
  lose = true
  await deliverOutbox()
  await deliverOutbox(new Date(Date.now() + 120000))
  assert.equal(sends, 2)
  assert.equal((await channelStatus(owner, agent)).channels.sms.last, "unknown")
  assert.equal(
    (await webhook(callback, { ...receipt, MessageSid: "SM" + code() })).status,
    200
  )
  assert.equal((await channelStatus(owner, agent)).channels.sms.last, "delivered")
  await insert()
  lose = false
  throttle = true
  await deliverOutbox()
  throttle = false
  await deliverOutbox(new Date(Date.now() + 120000))
  assert.equal(sends, 4)
  console.log(
    "PASS: signed local webhook, allowlisted owner, duplicate received once, chat and delivery, lost response not resent, status reconciled, 429 retried"
  )
  await webhook(smsCallback, { ...payload, MessageSid: stale })
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  page.setDefaultTimeout(16000)
  await page.goto(env.APP_URL + "/login")
  await page.locator("input[name=email]").fill("reader@example.test")
  await page.locator("input[type=password]").fill(password)
  await page.getByRole("button", { name: "登录", exact: true }).click()
  await page.waitForURL((u) => u.pathname !== "/login")
  await page.goto(env.APP_URL + "/settings?section=chat-apps")
  await page.getByText("专用号码尾号 0101 · 主人手机尾号 0102").waitFor()
  assert(!(await page.content()).includes(cfg.token))
  await page.getByRole("button", { name: "断开短信号码" }).click()
  await page.getByRole("button", { name: "核对并绑定号码" }).waitFor()
  assert.equal((await webhook(smsCallback, payload)).status, 404)
  await bind()
  await processPendingInbound(model(["Unreachable"]))
  assert.equal(prompts.length, 1)
  assert.equal(sends, 4)
  console.log(
    "PASS: masked mobile settings, disconnect revokes callbacks, old queued SMS ignored when reconnected; external SMS sent: 0"
  )
} finally {
  globalThis.fetch = restore
  await browser.close()
  if ((await channelStatus(owner, agent)).channels.sms.linked)
    await channelAction(owner, agent, { action: "sms-disconnect" })
  await pool.query(
    "DELETE FROM channel_inbound WHERE channel='sms' AND event_key=ANY($1::text[])",
    [[received, stale]]
  )
  await pool.end()
}
