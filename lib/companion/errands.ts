// Errands share task admission. Full Access starts explicit web assignments;
// other proposals wait for their owner to confirm the card.
import { and, eq, sql } from "drizzle-orm"
import { db, pool } from "@/db"
import { companionMessages, companions } from "@/db/schema"
import { HttpError } from "@/lib/errors"
import { requestCancellation } from "@/lib/task-control"
import type { WorkstationAccess } from "@/lib/agent/workstation-access"
import { submitTask } from "@/lib/tasks"
import { getSetting } from "@/lib/config"

async function ownedProposal(ownerId: string, messageId: string) {
  const [row] = await db
    .select({ message: companionMessages, timeZone: companions.timeZone })
    .from(companionMessages)
    .innerJoin(companions, eq(companions.agentId, companionMessages.agentId))
    .where(
      and(
        eq(companionMessages.id, messageId),
        eq(companionMessages.kind, "errand_proposal"),
        eq(companions.ownerId, ownerId)
      )
    )
  if (!row) throw new HttpError(404, "Errand proposal not found")
  return row
}

// Status moves pending → confirmed / cancelled exactly once
async function claim(messageId: string, status: "confirmed" | "cancelled") {
  const rows = await db
    .update(companionMessages)
    .set({
      metadata: sql`${companionMessages.metadata} || ${JSON.stringify({ status })}::jsonb`,
    })
    .where(
      and(
        eq(companionMessages.id, messageId),
        sql`${companionMessages.metadata}->>'status' = 'pending' AND ${companionMessages.supersededAt} IS NULL`
      )
    )
    .returning({ id: companionMessages.id })
  if (!rows.length) throw new HttpError(409, "This proposal was already answered")
}

export async function confirmErrand(
  ownerId: string,
  messageId: string,
  access: { workstationAccess?: WorkstationAccess; fullAccessChildren?: true } = {}
) {
  const { message, timeZone } = await ownedProposal(ownerId, messageId)
  const goal = (message.metadata as { goal: string }).goal
  return submitTask(ownerId, "companion", {
    agentId: message.agentId,
    companionProposalId: message.id,
    ...access,
    goal,
    clientRequestId: `errand:${messageId}`,
    timeZone,
    completionContract: { requireHumanReview: false },
    budget: {},
  })
}

// One direct assignment per source message, including repeated tool calls and lost replies.
export async function startChatErrand(
  ownerId: string,
  agentId: string,
  sourceMessageId: string,
  goal: string
) {
  const source = (
    await pool.query(
      `SELECT m.id FROM companion_messages m JOIN companions c ON c.agent_id=m.agent_id
     WHERE m.id=$1 AND m.agent_id=$2 AND c.owner_id=$3 AND m.role='user'
       AND m.channel='web' AND m.superseded_at IS NULL`,
      [sourceMessageId, agentId, ownerId]
    )
  ).rows[0]
  if (!source) throw new HttpError(404, "Source message not found")
  const id = `direct:${sourceMessageId}`
  const existing = (
    await pool.query("SELECT id FROM companion_messages WHERE id=$1", [id])
  ).rows[0]
  if (!existing) {
    if ((await getSetting("agent.workstationAccess")) !== "unattended")
      throw new HttpError(409, "Full Access 已变更，请重新选择本次任务权限")
    await db
      .insert(companionMessages)
      .values({
        id,
        agentId,
        role: "assistant",
        kind: "errand_proposal",
        channel: "web",
        content: goal,
        metadata: { goal, status: "pending", sourceMessageId, automatic: true },
      })
      .onConflictDoNothing()
  }
  const task = await confirmErrand(ownerId, id, { workstationAccess: "unattended" })
  const { message } = await ownedProposal(ownerId, id)
  return { task, message }
}

export async function cancelErrand(ownerId: string, messageId: string) {
  await ownedProposal(ownerId, messageId)
  await claim(messageId, "cancelled")
}

// Worker tick: when a confirmed errand's task ends, say so in the chat
export async function syncErrands() {
  const { rows } = await pool.query<{
    id: string
    agent_id: string
    status: string
    summary: string | null
    error: string | null
    task_id: string
  }>(
    `SELECT m.id,m.agent_id,t.status,t.result->>'summary' AS summary,t.error,t.id AS task_id
     FROM companion_messages m JOIN tasks t ON t.id=m.metadata->>'taskId'
     WHERE m.kind='errand_proposal' AND m.metadata->>'status'='confirmed'
     AND (t.status IN ('completed','failed','cancelled')
       OR (t.status='needs_review' AND NOT m.metadata ? 'reviewNotified'))`
  )
  for (const row of rows) {
    // A task stopped for review still holds her computer; tell the owner once and leave it open
    if (row.status === "needs_review") {
      await db.transaction(async (tx) => {
        await tx
          .update(companionMessages)
          .set({
            metadata: sql`${companionMessages.metadata} || '{"reviewNotified":true}'::jsonb`,
          })
          .where(eq(companionMessages.id, row.id))
        await tx.insert(companionMessages).values({
          agentId: row.agent_id,
          role: "assistant",
          kind: "errand_update",
          content: "这件事卡住了，需要你到任务页看一下再决定继续还是停掉。",
          metadata: { taskId: row.task_id, proposalId: row.id, outcome: row.status },
          channel: "web",
        })
      })
      continue
    }
    const text =
      row.status === "completed"
        ? `办完了。\n${row.summary ?? ""}`.trim()
        : row.status === "cancelled"
          ? "这件事被停掉了，没有做完。"
          : `这件事没办成：${row.error ?? "出错了"}`
    await db.transaction(async (tx) => {
      await tx
        .update(companionMessages)
        .set({
          metadata: sql`${companionMessages.metadata} || ${JSON.stringify({ status: "done" })}::jsonb`,
        })
        .where(eq(companionMessages.id, row.id))
      await tx.insert(companionMessages).values({
        agentId: row.agent_id,
        role: "assistant",
        kind: "errand_update",
        content: text,
        metadata: { taskId: row.task_id, proposalId: row.id, outcome: row.status },
        channel: "web",
      })
    })
  }
  return rows.length
}

// An errand stopped for review is left open for its owner (syncErrands tells them once), but it
// still holds her computer: a request that timed out on the network would otherwise keep every
// later errand queued behind it. After a while with no answer it is stopped, and she says so.
export const ERRAND_REVIEW_PATIENCE_MS = 20 * 60_000

export async function stopStalledErrands(
  now = new Date(),
  patienceMs = ERRAND_REVIEW_PATIENCE_MS
) {
  const { rows } = await pool.query<{ id: string; owner_id: string }>(
    `SELECT t.id,t.owner_id FROM tasks t
     JOIN companion_messages m ON m.metadata->>'taskId'=t.id
     WHERE m.kind='errand_proposal' AND m.metadata->>'status'='confirmed'
       AND t.status='needs_review' AND t.cancel_requested_at IS NULL
       AND t.updated_at < $1`,
    [new Date(now.getTime() - patienceMs)]
  )
  for (const row of rows) await requestCancellation(row.owner_id, row.id)
  return rows.length
}
