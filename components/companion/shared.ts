// Shared helpers for the companion chat, memory and persona screens.
import type { Companion as CompanionRow } from "@/db/schema"
import { pageLocale } from "@/lib/i18n/core"
import { translateMessage } from "@/lib/i18n/client"

export type View = CompanionRow & { name: string }
export type Snapshot = {
  content: string
  status: "active" | "candidate"
  kind?: "note" | "summary"
  topic?: string | null
}
export type Change = {
  id: string
  op: "add" | "update" | "delete"
  groupId: string | null
  origin: string
  actor: "model" | "user"
  before: Snapshot | null
  after: Snapshot | null
  reason: string | null
  sourceText: string | null
  createdAt: string
  undoneAt: string | null
}

export type Note = {
  id: string
  content: string
  source: string
  status: "active" | "candidate"
  kind: "note" | "summary"
  topic: string | null
  summaryId: string | null
  createdAt: string
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    cache: "no-store",
    ...init,
    headers: { "Content-Type": "application/json", ...init?.headers },
  })
  const result = await response.json()
  if (!response.ok)
    throw Object.assign(new Error(translateMessage(result.error)), { code: result.error })
  return result
}
export const send = (method: string, body: unknown) => ({
  method,
  body: JSON.stringify(body),
})
export const when = (value: string | Date, zone: string) =>
  new Date(value).toLocaleString(pageLocale(), {
    timeZone: zone,
    hour12: false,
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  })
// True when the page failed because no assistant exists yet
export const NO_AGENT = "Create an agent first"
export const errorCode = (cause: unknown) =>
  cause instanceof Error && "code" in cause ? String(cause.code) : ""
export const safeUrl = (value: string | null) =>
  value && /^https?:\/\//.test(value) ? value : null
