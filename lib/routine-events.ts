import { isDeepStrictEqual } from "node:util"
import { randomUUID, randomBytes, timingSafeEqual } from "node:crypto"
import { and, eq, isNull, sql } from "drizzle-orm"
import { z } from "zod"
import { db, pool } from "@/db"
import { routines, routineRuns } from "@/db/schema"
import { freezeRoutine, type RoutineTransaction } from "@/lib/routines"
import { encryptSecret, decryptSecret } from "@/lib/secrets"
import { env } from "@/lib/env"
import { routineEventGoal, ROUTINE_EVENT_LABEL } from "./routine-event-goal"
import { openMailbox } from "./connections"
import { mail, mailHeader, mailText, mailFiles } from "./mail-text"
import { HttpError } from "@/lib/errors"
import { redactSecrets } from "./redact-secrets"

const eventSchema = z
  .object({ id: z.string().min(1).max(200), data: z.unknown() })
  .refine(
    (value) => value.data !== undefined && JSON.stringify(value.data).length <= 12000,
    "Event data exceeds 12000 characters"
  )
const binding = (id: string) => `routine-webhook:${env.INSTALL_ID}:${id}`
export async function rotateRoutineWebhook(id: string) {
  const token = randomBytes(32).toString("base64url")
  const rows = await pool.query(
    "UPDATE routines SET webhook_cipher=$2 WHERE id=$1 AND deleted_at IS NULL AND event_trigger->>'kind'='webhook' RETURNING id",
    [id, encryptSecret(token, binding(id))]
  )
  if (!rows.rowCount) throw new HttpError(404, "Webhook routine not found")
  return { url: `${env.APP_URL}/api/routine-events/${encodeURIComponent(id)}`, token }
}
async function stageEvent(
  tx: RoutineTransaction,
  id: string,
  ownerId: string,
  eventId: string,
  data: unknown,
  at: Date,
  startedAt = at
) {
  const [routine] = await tx
    .select()
    .from(routines)
    .where(eq(routines.id, id))
    .for("update")
  if (!routine || routine.deletedAt || !routine.enabled || !routine.eventTrigger)
    throw new HttpError(409, "Event routine is paused or removed")
  const key = `routine:${id}:event:${eventId}`
  const [previous] = await tx
    .select()
    .from(routineRuns)
    .where(eq(routineRuns.requestKey, key))
  if (previous) {
    const snapshot = previous.snapshot!
    const original = Object.hasOwn(snapshot, "eventData")
      ? snapshot.eventData
      : JSON.parse(snapshot.input.goal.split(ROUTINE_EVENT_LABEL).at(-1)!)
    if (!isDeepStrictEqual(original, data))
      throw new HttpError(409, "Event ID already used with different data")
    return { runId: previous.id, reused: true }
  }
  const snapshot = await freezeRoutine(routine, ownerId, at, key)
  snapshot.eventData = data
  snapshot.input.goal = routineEventGoal(snapshot.input.goal, data)
  const runId = randomUUID()
  await tx.insert(routineRuns).values({
    id: runId,
    routineId: id,
    trigger: "event",
    status: "queued",
    requestKey: key,
    planVersion: routine.planVersion,
    snapshot,
    dueAt: at,
    startedAt,
  })
  return { runId, reused: false }
}
export async function acceptRoutineEvent(id: string, token: string, raw: unknown) {
  const event = eventSchema.parse(raw)
  return db.transaction(async (tx) => {
    const [routine] = await tx
      .select()
      .from(routines)
      .where(eq(routines.id, id))
      .for("update")
    if (!routine?.webhookCipher || routine.eventTrigger?.kind !== "webhook")
      throw new HttpError(404, "Webhook not found")
    const expected = Buffer.from(decryptSecret(routine.webhookCipher, binding(id))),
      given = Buffer.from(token)
    if (expected.length !== given.length || !timingSafeEqual(expected, given))
      throw new HttpError(401, "Invalid webhook token")
    const owner = await tx.execute<{ user_id: string }>(
      sql`SELECT user_id FROM owners ORDER BY id LIMIT 1`
    )
    return stageEvent(tx, id, owner.rows[0].user_id, event.id, event.data, new Date())
  })
}
async function readWatch(url: string) {
  const response = await fetch(url, {
    redirect: "error",
    signal: AbortSignal.timeout(15000),
    headers: { Accept: "text/html,text/plain,application/json" },
  })
  if (!response.ok) throw new Error(`Watch source returned ${response.status}`)
  const reader = response.body!.getReader(),
    chunks: Uint8Array[] = []
  let size = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.length
    if (size > 100000) {
      await reader.cancel()
      throw new Error("Watch source exceeds 100000 bytes")
    }
    chunks.push(value)
  }
  return Buffer.concat(chunks).toString("utf8")
}
export async function stageChangedRoutines(now = new Date()) {
  const due = await db
    .select()
    .from(routines)
    .where(
      and(
        eq(routines.enabled, true),
        isNull(routines.deletedAt),
        sql`${routines.eventTrigger}->>'kind'='url_change' AND ${routines.nextWatchAt}<=${now}`
      )
    )
    .limit(20)
  let triggered = 0
  for (const candidate of due) {
    if (candidate.eventTrigger?.kind !== "url_change") continue
    let content: string | undefined, error: string | undefined
    try {
      content = await readWatch(candidate.eventTrigger.url)
    } catch (cause) {
      error = cause instanceof Error ? cause.message : String(cause)
    }
    await db.transaction(async (tx) => {
      const [current] = await tx
        .select()
        .from(routines)
        .where(eq(routines.id, candidate.id))
        .for("update")
      if (
        !current.enabled ||
        current.deletedAt ||
        current.planVersion !== candidate.planVersion ||
        !current.nextWatchAt ||
        current.nextWatchAt > now ||
        current.eventTrigger?.kind !== "url_change"
      )
        return
      if (
        content !== undefined &&
        current.watchState &&
        current.watchState.content !== content
      ) {
        const owner = await tx.execute<{ user_id: string }>(
          sql`SELECT user_id FROM owners ORDER BY id LIMIT 1`
        )
        await stageEvent(
          tx,
          current.id,
          owner.rows[0].user_id,
          `change:${current.planVersion}:${current.watchState.revision + 1}`,
          {
            url: current.eventTrigger.url,
            changedAt: now.toISOString(),
            previous: current.watchState.content.slice(0, 5000),
            current: content.slice(0, 5000),
          },
          now
        )
        triggered++
      }
      await tx
        .update(routines)
        .set({
          nextWatchAt: new Date(
            now.getTime() + current.eventTrigger.everyMinutes * 60000
          ),
          lastError: error ?? null,
          ...(content !== undefined
            ? {
                watchState: {
                  content,
                  revision:
                    (current.watchState?.revision ?? 0) +
                    (current.watchState?.content === content ? 0 : 1),
                },
              }
            : {}),
        })
        .where(eq(routines.id, current.id))
    })
  }
  return triggered
}

// The user's due date travels with the follow-up, not the plan version. A
// pause, edit or restart cannot repeat a run for the same entry and date.
export async function stageFollowupRoutines(now = new Date()) {
  return db.transaction(async (tx) => {
    const { rows } = await tx.execute<{
      id: string
      entry: string
      owner: string
      due: string
      deadline: Date
      title: string
      body: string
      condition: string
    }>(sql`
      SELECT r.id,l.id AS entry,l.owner_id AS owner,l.due_date::text AS due,at.deadline,
        l.title,l.body,r.watch_state->>'content' AS condition
      FROM routines r JOIN library_entries l ON l.id=r.event_trigger->>'entryId'
      JOIN owners o ON o.user_id=l.owner_id
      CROSS JOIN LATERAL (SELECT (l.due_date+(r.event_trigger->>'time')::time) AT TIME ZONE r.time_zone AS deadline) at
      WHERE r.enabled AND r.deleted_at IS NULL AND r.event_trigger->>'kind'='followup_due'
        AND l.kind='followup' AND NOT l.done
        AND (r.watch_state->>'content' <> 'open' OR NOT EXISTS (SELECT 1 FROM library_mail_watches w WHERE w.entry_id=l.id))
        AND at.deadline<=${now.toISOString()}::timestamptz
        AND NOT EXISTS (SELECT 1 FROM routine_runs rr
          WHERE rr.request_key='routine:'||r.id||':event:followup:'||l.id||':'||l.due_date::text)
      ORDER BY at.deadline,r.id FOR UPDATE OF r,l SKIP LOCKED`)
    let staged = 0
    for (const row of rows) {
      const deadline = new Date(row.deadline)
      if (row.condition !== "open") {
        const verified = await tx.execute(sql`
          SELECT 1 FROM library_mail_watches w JOIN app_connections a ON a.id=w.connection_id
          WHERE w.entry_id=${row.entry} AND a.owner_id=${row.owner} AND w.completion=${row.condition}
            AND a.enabled AND a.tokens_cipher IS NOT NULL AND a.revision=w.revision
            AND w.last_error IS NULL AND w.last_checked>=${deadline.toISOString()}::timestamptz
            AND w.next_check>${now.toISOString()}::timestamptz FOR SHARE OF w,a SKIP LOCKED`)
        if (!verified.rowCount) continue
      }
      const run = await stageEvent(
        tx,
        row.id,
        row.owner,
        `followup:${row.entry}:${row.due}`,
        {
          kind: "followup_due",
          entryId: row.entry,
          due: row.due,
          deadline: deadline.toISOString(),
          condition: row.condition,
          title: redactSecrets(row.title),
          notes: redactSecrets(row.body),
          source: "/library?entry=" + encodeURIComponent(row.entry),
        },
        deadline,
        now
      )
      if (!run.reused) staged++
    }
    return staged
  })
}

const historyPage = z.object({
  historyId: z.string().regex(/^\d+$/),
  nextPageToken: z.string().optional(),
  history: z
    .array(
      z.object({
        messagesAdded: z
          .array(z.object({ message: z.object({ id: z.string().min(1) }) }))
          .optional(),
      })
    )
    .default([]),
})

export async function stageMailboxRoutines(now = new Date()) {
  const due = await db
    .select()
    .from(routines)
    .where(
      and(
        eq(routines.enabled, true),
        isNull(routines.deletedAt),
        sql`${routines.eventTrigger}->>'kind'='mailbox' AND ${routines.nextWatchAt}<=${now}`
      )
    )
    .orderBy(routines.nextWatchAt)
    .limit(10)
  if (!due.length) return 0
  const {
    rows: [owner],
  } = await pool.query("SELECT user_id FROM owners")
  let accepted = 0
  for (const plan of due) {
    const trigger = plan.eventTrigger
    if (trigger?.kind !== "mailbox" || !plan.watchState) continue
    const cursor = plan.watchState
    try {
      const inbox = await openMailbox(owner.user_id, trigger.connection, trigger.address)
      const ids = new Set<string>()
      let pageToken: string | undefined, through: string
      do {
        const query = new URLSearchParams({
          startHistoryId: cursor.content,
          historyTypes: "messageAdded",
        })
        if (pageToken) query.set("pageToken", pageToken)
        const page = historyPage.parse(await inbox.get("history?" + query))
        for (const item of page.history)
          for (const m of item.messagesAdded ?? []) ids.add(m.message.id)
        pageToken = page.nextPageToken
        through = page.historyId
      } while (pageToken)
      const events: {
        id: string
        thread: string | null
        from: string
        subject: string
        connection: string
        attachments: { name: string; part: string }[]
        body: string
      }[] = []
      for (const id of ids) {
        const raw = await inbox.get("messages/" + encodeURIComponent(id) + "?format=full")
        if (raw === null) continue // Deleted before the history poll.
        const message = mail.parse(raw)
        const from = mailHeader(message, "from")?.trim() ?? ""
        const sender = from.match(/^[^<>]*<([^<>]+)>$/)?.[1] ?? from
        // Filter using the receiving provider's result, not just the display name.
        const result = mailHeader(message, "authentication-results") ?? ""
        const domain = trigger.sender.split("@")[1].toLowerCase()
        const verified =
          /^\s*mx\.google\.com\s*;/i.test(result) &&
          result
            .split(";")
            .some(
              (rule) =>
                /^\s*dmarc=pass\b/i.test(rule) &&
                /\bheader\.from=([^\s;]+)/i.exec(rule)?.[1].toLowerCase() === domain
            )
        if (
          !verified ||
          id !== message.id ||
          sender.toLowerCase() !== trigger.sender.toLowerCase() ||
          !message.labelIds.includes("INBOX") ||
          message.labelIds.some((v) => ["DRAFT", "SPAM", "TRASH", "SENT"].includes(v)) ||
          (mailHeader(message, "auto-submitted") ?? "no").toLowerCase() !== "no"
        )
          continue
        events.push({
          id,
          thread: message.threadId ?? null,
          from: trigger.sender,
          subject: (mailHeader(message, "subject") ?? "").slice(0, 500),
          connection: trigger.connection,
          attachments: mailFiles(message).map((f) => ({ name: f.name, part: f.part })),
          body: mailText(message).slice(0, 8000),
        })
      }
      accepted += await db.transaction(async (tx) => {
        const [current] = await tx
          .select()
          .from(routines)
          .where(eq(routines.id, plan.id))
          .for("update")
        if (
          !current?.enabled ||
          current.deletedAt ||
          current.planVersion !== plan.planVersion ||
          current.watchState?.content !== cursor.content
        )
          return 0
        const bound = await tx.execute(
          sql`SELECT id FROM app_connections WHERE owner_id=${owner.user_id} AND id=${trigger.connection} AND revision=${inbox.revision} AND enabled FOR SHARE`
        )
        if (!bound.rowCount) throw new HttpError(409, "Google 连接已变化")
        let count = 0
        for (const event of events) {
          const result = await stageEvent(
            tx,
            plan.id,
            owner.user_id,
            "mail:" + event.id,
            event,
            now
          )
          if (!result.reused) count++
        }
        await tx
          .update(routines)
          .set({
            nextWatchAt: new Date(+now + 120000),
            watchState: { content: through, revision: inbox.revision },
            lastError: null,
          })
          .where(eq(routines.id, plan.id))
        return count
      })
    } catch (e) {
      await db
        .update(routines)
        .set({
          lastError:
            e instanceof HttpError ? e.message : "邮箱同步失败，请核对连接后重试",
          nextWatchAt: new Date(+now + 120000),
        })
        .where(
          and(
            eq(routines.id, plan.id),
            eq(routines.planVersion, plan.planVersion),
            eq(routines.nextWatchAt, plan.nextWatchAt!)
          )
        )
    }
  }
  return accepted
}
