// Pure scheduling rules for a companion's life sessions and shares (no database access).
import type { Companion, CompanionRhythm } from "@/db/schema"

const SLOT_GRACE_MINUTES = 120
const SHARE_SPACING_MS = 2 * 3600_000
const SHARE_EXPIRY_MS = 24 * 3600_000

function localClock(at: Date, timeZone: string) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    })
      .formatToParts(at)
      .map((part) => [part.type, part.value])
  )
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    minutes: Number(parts.hour) * 60 + Number(parts.minute),
  }
}
const toMinutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3))

// Slots of today whose time has passed within the grace window. A slot missed by longer
// (worker down) is dropped instead of starting a stale session.
export function dueLifeSlots(now: Date, timeZone: string, times: string[]) {
  const { date, minutes } = localClock(now, timeZone)
  return times
    .filter((slot) => {
      const late = minutes - toMinutes(slot)
      return late >= 0 && late <= SLOT_GRACE_MINUTES
    })
    .map((slot) => ({ date, slot }))
}

// Quiet hours may wrap midnight (23:00 → 08:00)
export function inQuietHours(now: Date, timeZone: string, start: string, end: string) {
  const { minutes } = localClock(now, timeZone)
  const from = toMinutes(start)
  const to = toMinutes(end)
  if (from === to) return false
  return from < to ? minutes >= from && minutes < to : minutes >= from || minutes < to
}

export type RhythmState = {
  state: "online" | "asleep" | "nap" | "away"
  label: string | null
}

// Sleep beats nap beats away. Only "online" does her own things or sends first.
export function rhythmAt(
  now: Date,
  timeZone: string,
  rhythm: CompanionRhythm
): RhythmState {
  const within = (block: { start: string; end: string }) =>
    inQuietHours(now, timeZone, block.start, block.end)
  if (within(rhythm.sleep)) return { state: "asleep", label: rhythm.sleep.label ?? null }
  if (rhythm.nap && within(rhythm.nap))
    return { state: "nap", label: rhythm.nap.label ?? null }
  const away = rhythm.away.find(within)
  if (away) return { state: "away", label: away.label ?? null }
  return { state: "online", label: null }
}

export type ShareDecision = { send: true } | { send: false; skip?: string }

export function decideShare(input: {
  now: Date
  companion: Pick<
    Companion,
    "sharesPaused" | "maxSharesPerDay" | "quietStart" | "quietEnd" | "timeZone" | "rhythm"
  >
  createdAt: Date
  sentToday: number
  lastSentAt: Date | null
}): ShareDecision {
  const { now, companion } = input
  if (now.getTime() - input.createdAt.getTime() > SHARE_EXPIRY_MS)
    return { send: false, skip: "expired" }
  if (companion.sharesPaused) return { send: false }
  if (input.sentToday >= companion.maxSharesPerDay) return { send: false }
  if (inQuietHours(now, companion.timeZone, companion.quietStart, companion.quietEnd))
    return { send: false }
  if (rhythmAt(now, companion.timeZone, companion.rhythm).state !== "online")
    return { send: false }
  if (input.lastSentAt && now.getTime() - input.lastSentAt.getTime() < SHARE_SPACING_MS)
    return { send: false }
  return { send: true }
}

// Only the limits the owner set apply; null when today's set allowance is used up
export function lifeBudgetForSession(input: {
  sessionMaxSteps: number | null
  dailyBudgetMicros: number | null
  spentTodayMicros: number
}) {
  const steps = input.sessionMaxSteps === null ? {} : { maxSteps: input.sessionMaxSteps }
  if (input.dailyBudgetMicros === null) return steps
  const remaining = input.dailyBudgetMicros - input.spentTodayMicros
  return remaining > 0 ? { ...steps, maxCostMicros: remaining } : null
}
