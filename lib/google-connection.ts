import { z } from "zod"
import { documentText } from "./document-index"
import { mail, mailText, mailFiles, mailHeader } from "./mail-text"
import { HttpError } from "@/lib/errors"
import type { ConnectionTool } from "./connection-schema"
const line = z
  .string()
  .min(1)
  .max(1000)
  .refine((value) => !/[\r\n]/.test(value))
const datePoint = z.union([
  z.strictObject({ date: z.iso.date() }),
  z.strictObject({
    dateTime: z.iso.datetime({ offset: true }),
    timeZone: z.string().min(1).optional(),
  }),
])
const event = z
  .strictObject({
    summary: z.string().min(1).max(1000),
    description: z.string().max(16000).optional(),
    start: datePoint,
    end: datePoint,
    recurrence: z
      .array(
        z
          .string()
          .max(512)
          .regex(/^RRULE:FREQ=(?:DAILY|WEEKLY|MONTHLY|YEARLY)(?:;[A-Z]+=[A-Z0-9,+-]+)*$/)
      )
      .min(1)
      .max(1)
      .optional(),
    attendees: z
      .array(z.strictObject({ email: z.email() }))
      .max(50)
      .optional(),
  })
  .refine((e) => {
    if ("date" in e.start) return "date" in e.end && e.start.date < e.end.date
    if (
      !("dateTime" in e.end) ||
      Date.parse(e.end.dateTime) <= Date.parse(e.start.dateTime)
    )
      return false
    return !e.recurrence || (!!e.start.timeZone && !!e.end.timeZone)
  }, "Use the same date type and a later end. Recurring timed events require a time zone.")
const message = z.strictObject({
  to: z.array(z.email()).min(1).max(50),
  subject: line,
  body: z.string().min(1).max(40000),
})
export const mailSummary = z.object({
  id: z.string(),
  threadId: z.string().optional(),
  subject: z.string(),
  from: z.string(),
  date: z.string(),
  body: z.string(),
  files: z.array(
    z.object({ part: z.string(), name: z.string(), size: z.number().optional() })
  ),
})
const schemas = {
  email_list: z.strictObject({
    query: z.string().max(1000).optional(),
    pageToken: z.string().optional(),
    maxResults: z.number().int().min(1).max(50).default(20),
  }),
  email_read: z.strictObject({ id: z.string().min(1).max(200) }),
  email_attachment: z.strictObject({
    id: z.string().min(1).max(200),
    part: z.string().min(1).max(200),
  }),
  email_draft: message,
  email_send: message,
  calendar_list: z.strictObject({
    calendarId: z.string().default("primary"),
    timeMin: z.iso.datetime({ offset: true }).optional(),
    timeMax: z.iso.datetime({ offset: true }).optional(),
    pageToken: z.string().optional(),
  }),
  calendar_create: z.strictObject({ calendarId: z.string().default("primary"), event }),
  calendar_update: z.strictObject({
    calendarId: z.string().default("primary"),
    eventId: z.string().min(1),
    event,
  }),
  calendar_delete: z.strictObject({
    calendarId: z.string().default("primary"),
    eventId: z.string().min(1),
  }),
}
const descriptions = {
  email_list: "Search Gmail messages; returns IDs and nextPageToken.",
  email_read: "Read message text and available file names and part IDs.",
  email_attachment:
    "Read text from one Gmail file by message id and part listed by email_read.",
  email_draft: "Save a new Gmail draft for review, without sending it.",
  email_send:
    "Send an email to exact recipients with the given subject and body. Requires owner approval.",
  calendar_list: "List calendar events within dates, with pagination.",
  calendar_create:
    "Create an event. For all-day use start.date and exclusive end.date. Recurrence example: [RRULE:FREQ=WEEKLY;BYDAY=MO]. Timed recurrence needs a timeZone for start and end.",
  calendar_update: "Replace the named event details. Requires owner approval.",
  calendar_delete: "Delete an event. Requires owner approval.",
}
export const googleTools: ConnectionTool[] = Object.entries(schemas).map(
  ([name, schema]) => ({
    name,
    description: descriptions[name as keyof typeof descriptions],
    inputSchema: z.toJSONSchema(schema, { io: "input" }),
    readOnly: ["email_list", "email_read", "email_attachment", "calendar_list"].includes(
      name
    ),
  })
)
export async function callGoogle(
  token: string,
  tool: string,
  raw: Record<string, unknown>
) {
  if (!Object.hasOwn(schemas, tool)) throw new HttpError(400, "Unknown Google tool")
  const args = schemas[tool as keyof typeof schemas].parse(raw) as Record<string, any>
  let url: URL,
    method = "GET",
    body: unknown
  if (tool === "email_list") {
    url = new URL("https://gmail.googleapis.com/gmail/v1/users/me/messages")
    if (args.query) url.searchParams.set("q", args.query)
    url.searchParams.set("maxResults", String(args.maxResults))
    if (args.pageToken) url.searchParams.set("pageToken", args.pageToken)
  } else if (tool === "email_read" || tool === "email_attachment") {
    url = new URL(
      `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(args.id)}`
    )
    url.searchParams.set("format", "full")
  } else if (tool === "email_send" || tool === "email_draft") {
    url = new URL(
      "https://gmail.googleapis.com/gmail/v1/users/me/" +
        (tool === "email_draft" ? "drafts" : "messages/send")
    )
    method = "POST"
    body = {
      raw: Buffer.from(
        `To: ${args.to.join(", ")}\r\nSubject: =?UTF-8?B?${Buffer.from(args.subject).toString("base64")}?=\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${Buffer.from(args.body).toString("base64")}`
      ).toString("base64url"),
    }
    if (tool === "email_draft") body = { message: body }
  } else {
    url = new URL(
      `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(args.calendarId)}/events${args.eventId ? "/" + encodeURIComponent(args.eventId) : ""}`
    )
    if (tool === "calendar_list") {
      url.searchParams.set("maxResults", "50")
      url.searchParams.set("singleEvents", "true")
      url.searchParams.set("orderBy", "startTime")
      for (const key of ["timeMin", "timeMax", "pageToken"])
        if (args[key]) url.searchParams.set(key, args[key])
    } else {
      method =
        tool === "calendar_create"
          ? "POST"
          : tool === "calendar_update"
            ? "PUT"
            : "DELETE"
      body = args.event
      url.searchParams.set("sendUpdates", "all")
    }
  }
  const response = await fetch(url, {
    method,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
    redirect: "error",
    signal: AbortSignal.timeout(30000),
  })
  if (!response.ok) throw new HttpError(502, `Google returned ${response.status}`)
  if (tool === "email_read" || tool === "email_attachment") {
    const item = mail.parse(await response.json())
    const files = mailFiles(item)
    if (tool === "email_read")
      return {
        id: item.id,
        threadId: item.threadId,
        subject: mailHeader(item, "subject") || "",
        from: mailHeader(item, "from") || "",
        date: mailHeader(item, "date") || "",
        body: mailText(item),
        files: files.map(({ part, name, body }) => ({ part, name, size: body.size })),
      }
    const file = files.find((f) => f.part === args.part)
    if (!file || item.id !== args.id) throw new HttpError(404, "附件已不可用")
    const limit = 20 * 1024 * 1024
    if ((file.body.size ?? 0) > limit) throw new HttpError(400, "附件超过 20 MB")
    let content = file.body.data
    if (file.body.attachmentId) {
      url.search = ""
      url.pathname += "/attachments/" + encodeURIComponent(file.body.attachmentId)
      const part = await fetch(url, {
        headers: { Authorization: "Bearer " + token },
        redirect: "error",
        signal: AbortSignal.timeout(30000),
      })
      if (!part.ok) throw new HttpError(502, "Google returned " + part.status)
      content = z
        .object({ data: z.string().max(Math.ceil((limit * 4) / 3) + 2) })
        .parse(await part.json()).data
    }
    if (!content) throw new HttpError(422, "附件没有可提取的文字")
    const bytes = Buffer.from(content, "base64url")
    if (
      bytes.length > limit ||
      (file.body.size !== undefined && file.body.size !== bytes.length)
    )
      throw new HttpError(422, "附件大小与原件不一致")
    const text = await documentText(file.name, bytes)
    if (!text) throw new HttpError(422, "附件没有可提取的文字")
    return { name: file.name, text, size: bytes.length }
  }
  return response.status === 204 ? { deleted: true } : response.json()
}
