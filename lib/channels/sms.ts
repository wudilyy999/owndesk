import { createHmac, randomUUID, timingSafeEqual } from "node:crypto"
import { eq, and, sql } from "drizzle-orm"
import { z } from "zod"
import { db, pool } from "@/db"
import { channelLinks, settings } from "@/db/schema"
import { getSetting } from "@/lib/config"
import { encryptSecret } from "@/lib/secrets"
import { HttpError } from "@/lib/errors"
import { env } from "@/lib/env"
import { enqueueInbound } from "./inbound"
import { egressFetch } from "./egress"
import { ChannelSendError, type ChannelAdapter } from "./types"

const number = z
  .string()
  .trim()
  .regex(/^\+[1-9]\d{6,14}$/)
export const smsInput = z
  .object({
    account: z
      .string()
      .trim()
      .regex(/^AC[0-9a-fA-F]{32}$/),
    token: z.string().trim().min(16).max(200),
    line: number,
    peer: number,
  })
  .refine((data) => data.line !== data.peer)
type Account = z.infer<typeof smsInput> & { binding: string }
const key = "sms.account"
const sid = /^(?:SM|MM)[0-9a-fA-F]{32}$/
export const smsCallback = new URL("/api/channels/sms", env.APP_URL).href
const api = (account: string) =>
  "https://api.twilio.com/2010-04-01/Accounts/" + account + "/"
const headers = (config: z.infer<typeof smsInput>) => ({
  Authorization:
    "Basic " + Buffer.from(config.account + ":" + config.token).toString("base64"),
})
async function account(): Promise<Account | null> {
  const stored = await getSetting(key)
  return stored ? JSON.parse(stored) : null
}
export async function configureSms(owner: string, agent: string, raw: unknown) {
  const parsed = smsInput.safeParse(raw)
  if (!parsed.success)
    throw new HttpError(422, "请检查 Twilio 账号、授权信息和两个不同的国际号码")
  const config = parsed.data
  const query = new URLSearchParams({ PhoneNumber: config.line })
  const res = await egressFetch(
    api(config.account) + "IncomingPhoneNumbers.json?" + query,
    { headers: headers(config), redirect: "error" }
  ).catch(() => {
    throw new HttpError(502, "号码核对未完成，请稍后重试")
  })
  if (!res.ok) throw new HttpError(409, "请检查 Twilio 账户和号码")
  const result = z
    .object({
      incoming_phone_numbers: z.array(
        z.object({
          phone_number: z.string(),
          capabilities: z.object({
            sms: z.boolean().optional(),
            SMS: z.boolean().optional(),
          }),
        })
      ),
    })
    .parse(await res.json())
  if (
    !result.incoming_phone_numbers.some(
      (n) => n.phone_number === config.line && (n.capabilities.sms || n.capabilities.SMS)
    )
  )
    throw new HttpError(422, "该账户未开通此号码的短信服务")
  const binding = randomUUID(),
    value = encryptSecret(JSON.stringify({ ...config, binding }))
  await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(71261239)`)
    if (
      (
        await tx
          .select({ id: channelLinks.id })
          .from(channelLinks)
          .where(eq(channelLinks.channel, "sms"))
      ).length
    )
      throw new HttpError(409, "请先断开现有号码")
    await tx
      .insert(settings)
      .values({ key, value, updatedAt: new Date() })
      .onConflictDoUpdate({ target: settings.key, set: { value, updatedAt: new Date() } })
    await tx
      .insert(channelLinks)
      .values({ agentId: agent, ownerId: owner, externalId: binding, channel: "sms" })
  })
  return { linked: true }
}
export async function disconnectSms(owner: string, agent: string) {
  await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(71261239)`)
    const [row] = await tx
      .delete(channelLinks)
      .where(
        and(
          eq(channelLinks.ownerId, owner),
          eq(channelLinks.agentId, agent),
          eq(channelLinks.channel, "sms")
        )
      )
      .returning({ id: channelLinks.id })
    if (!row) throw new HttpError(404, "找不到该短信连接")
    await tx.delete(settings).where(eq(settings.key, key))
  })
  return { disconnected: true }
}
export async function smsStatus(linkId?: string) {
  const config = linkId ? await account() : null
  const last = linkId
    ? (
        await pool.query(
          "SELECT status,context->>'smsStatus' AS delivery FROM channel_outbox WHERE link_id=$1 AND kind='reply' ORDER BY created_at DESC LIMIT 1",
          [linkId]
        )
      ).rows[0]
    : null
  return {
    webhookUrl: smsCallback,
    ending: config?.line.slice(-4),
    peerEnding: config?.peer.slice(-4),
    last: last?.delivery ?? last?.status ?? null,
  }
}
export async function receiveSms(request: Request) {
  const config = await account()
  if (!config) throw new HttpError(404, "短信渠道未连接")
  const url = new URL(request.url)
  if (
    !request.headers
      .get("content-type")
      ?.startsWith("application/x-www-form-urlencoded") ||
    Number(request.headers.get("content-length")) > 65536
  )
    throw new HttpError(400, "短信格式无效")
  const body = await request.text()
  if (body.length > 65536) throw new HttpError(400, "短信格式无效")
  const form = new URLSearchParams(body)
  const fields = [...new Set(form.keys())].sort()
  if (fields.some((k) => form.getAll(k).length !== 1))
    throw new HttpError(400, "短信格式无效")
  const signed = smsCallback + url.search + fields.map((k) => k + form.get(k)).join("")
  const expected = createHmac("sha1", config.token).update(signed).digest()
  const actual = Buffer.from(request.headers.get("x-twilio-signature") ?? "", "base64")
  if (
    expected.length !== actual.length ||
    !timingSafeEqual(expected, actual) ||
    form.get("AccountSid") !== config.account
  )
    throw new HttpError(403, "短信回调无效")
  const message = form.get("MessageSid") ?? ""
  if (!sid.test(message)) throw new HttpError(400, "短信格式无效")
  const item = url.searchParams.get("outbox")
  if (item) {
    if (form.get("To") !== config.peer || form.get("From") !== config.line) return false
    const stage = z
      .enum(["delivered", "failed", "undelivered"])
      .safeParse(form.get("MessageStatus"))
    if (!stage.success) return false
    const receipt = await pool.query(
      `UPDATE channel_outbox o SET context=coalesce(o.context,'{}'::jsonb)||jsonb_build_object('smsId',$3::text,'smsStatus',$4::text),status=CASE WHEN $4='delivered' THEN 'sent' ELSE 'failed' END FROM channel_links l WHERE o.id=$1 AND o.link_id=l.id AND l.channel='sms' AND l.external_id=$2 AND (o.context->>'smsId' IS NULL OR o.context->>'smsId'=$3) AND o.context->>'smsStatus' IS NULL`,
      [item, config.binding, message, stage.data]
    )
    return !!receipt.rowCount
  }
  const text = form.get("Body")?.trim()
  if (!text || form.get("From") !== config.peer || form.get("To") !== config.line)
    return false
  return enqueueInbound({
    channel: "sms",
    eventKey: message,
    externalId: config.binding,
    text,
    context: { smsInbound: message },
  })
}

export const smsAdapter: ChannelAdapter = {
  id: "sms",
  label: "Twilio SMS",
  maxLength: 1600,
  proactive: "never",
  plan: (_link, kind) =>
    kind === "reply"
      ? { mode: "send" }
      : { mode: "hold", reason: "Only respond to an incoming SMS" },
  onInbound: () => ({}),
  async sendUnlinked() {
    throw new ChannelSendError("短信渠道未连接")
  },
  async send(link, item) {
    const config = await account()
    if (!config || link.externalId !== config.binding)
      throw new ChannelSendError("短信渠道未连接")
    if (item.text.length > 1600) throw new ChannelSendError("短信过长，请在网页查看回复")
    const callback = new URL(smsCallback)
    callback.searchParams.set("outbox", item.id)
    const form = new URLSearchParams({
      From: config.line,
      To: config.peer,
      Body: item.text,
      StatusCallback: callback.href,
    })
    const result = await egressFetch(api(config.account) + "Messages.json", {
      method: "POST",
      headers: {
        ...headers(config),
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: form.toString(),
      redirect: "error",
    }).catch(() => null)
    if (result?.status === 429)
      throw new ChannelSendError("短信服务限流", { retryable: true })
    if (result && result.status >= 400 && result.status < 500 && result.status !== 408)
      throw new ChannelSendError("短信服务拒绝发送")
    const receipt = result?.ok
      ? z
          .object({ sid: z.string().regex(sid) })
          .safeParse(await result.json().catch(() => null))
      : null
    if (!receipt?.success)
      throw new ChannelSendError("短信发送结果待核对", { uncertain: true })
    await pool.query(
      "UPDATE channel_outbox SET context=coalesce(context,'{}'::jsonb)||jsonb_build_object('smsId',$2::text) WHERE id=$1",
      [item.id, receipt.data.sid]
    )
  },
}
