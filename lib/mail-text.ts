import { z } from "zod"
type Part = {
  mimeType?: string
  filename?: string
  body?: { data?: string; attachmentId?: string; size?: number }
  parts?: Part[]
}
const part: z.ZodType<Part> = z.lazy(() =>
  z.object({
    mimeType: z.string().optional(),
    filename: z.string().optional(),
    body: z
      .object({
        data: z.string().optional(),
        attachmentId: z.string().optional(),
        size: z.int().nonnegative().optional(),
      })
      .optional(),
    parts: z.array(part).optional(),
  })
)
export const mail = z.object({
  id: z.string().min(1),
  threadId: z.string().optional(),
  internalDate: z
    .string()
    .regex(/^\d{1,14}$/)
    .optional(),
  labelIds: z.array(z.string()).default([]),
  snippet: z.string().optional(),
  payload: z
    .object({
      mimeType: z.string().optional(),
      filename: z.string().optional(),
      headers: z.array(z.object({ name: z.string(), value: z.string() })).optional(),
      body: z
        .object({
          data: z.string().optional(),
          attachmentId: z.string().optional(),
          size: z.int().nonnegative().optional(),
        })
        .optional(),
      parts: z.array(part).optional(),
    })
    .optional(),
})
export function mailText(message: z.infer<typeof mail>, currentOnly = false) {
  const parts: { plain: string[]; html: string[] } = { plain: [], html: [] }
  let remaining = 240000
  function visit(p: Part) {
    if (!remaining || p.filename || p.mimeType === "message/rfc822") return
    if (p.body?.data && ["text/html", "text/plain"].includes(p.mimeType || "")) {
      let value = Buffer.from(p.body.data.slice(0, 320000), "base64url").toString("utf8")
      if (p.mimeType === "text/html") {
        if (currentOnly)
          value = value
            .split(
              /<blockquote\b|<[^>]+(?:gmail_quote|yahoo_quoted|divRplyFwdMsg)/i,
              1
            )[0]
            .replace(/<(?:br|div|p)\b[^>]*>/gi, "\n")
        value = value
          .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, " ")
          .replace(/<[^>]*>/g, " ")
          .replace(/&nbsp;/gi, " ")
          .replace(/&amp;/gi, "&")
      }
      const target = p.mimeType === "text/plain" ? "plain" : "html"
      parts[target].push(value.slice(0, remaining))
      remaining -= Math.min(remaining, value.length)
    }
    for (const c of p.parts ?? []) visit(c)
  }
  if (message.payload) visit(message.payload)
  return (
    (parts.plain.length ? parts.plain : parts.html).join("\n").trim() ||
    (!currentOnly && message.snippet) ||
    ""
  ).replaceAll("\0", "")
}
export const mailHeader = (m: z.infer<typeof mail>, name: string) =>
  m.payload?.headers?.find((h) => h.name.toLowerCase() === name)?.value

export function mailFiles(message: z.infer<typeof mail>) {
  const files: { part: string; name: string; body: NonNullable<Part["body"]> }[] = []
  function visit(item: Part, part: string) {
    if (item.filename && item.body) {
      files.push({ part, name: item.filename, body: item.body })
      return
    }
    if (item.mimeType === "message/rfc822") return
    item.parts?.forEach((child, n) => visit(child, part + "." + n))
  }
  if (message.payload) visit(message.payload, "0")
  return files
}
