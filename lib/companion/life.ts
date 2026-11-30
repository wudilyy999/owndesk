// A companion's own daily life: scheduled browsing sessions that log what was done, plus a
// share queue that decides what actually reaches the person (daily limit, quiet hours, pause).
import { and, desc, eq } from "drizzle-orm"
import { db, pool } from "@/db"
import {
  agents,
  companionMessages,
  companions,
  lifeActivities,
  lifeShares,
  type Companion,
} from "@/db/schema"
import { findPrice } from "@/lib/providers/pricing"
import { modelContextWindow, resolveModelSpec } from "@/lib/providers/registry"
import { getCustomPrices } from "@/lib/spend"
import { requestCancellation } from "@/lib/task-control"
import { submitTask } from "@/lib/tasks"
import {
  DEFAULT_CONTEXT_LIMITS,
  estimateContextTokens,
  fittingPrefix,
  inputBudget,
} from "@/lib/agent/context"
import { decideShare, dueLifeSlots, lifeBudgetForSession, rhythmAt } from "./rules"

export async function lifeSpentToday(agentId: string, timeZone: string, now: Date) {
  const { rows } = await pool.query<{ spent: string; unknown: number }>(
    `SELECT COALESCE(sum(COALESCE(a.cost_micros,a.reconciled_cost_micros)),0)::text AS spent,
     count(*) FILTER(WHERE a.status<>'pending' AND a.cost_micros IS NULL AND a.reconciled_cost_micros IS NULL)::int AS unknown
     FROM task_model_attempts a JOIN tasks t ON t.id=a.task_id
     WHERE t.agent_id=$1 AND t.config_snapshot ? 'lifeSession' AND NOT (t.config_snapshot->'lifeSession' ? 'coview')
     AND (a.started_at AT TIME ZONE $2)::date = ($3::timestamptz AT TIME ZONE $2)::date`,
    [agentId, timeZone, now]
  )
  return { spent: Number(rows[0].spent), unknown: rows[0].unknown }
}

// Prompt ideas: SillyTavern-style character fields drive what she is curious about; recent
// log titles stop repeats; notes about the person shape what she might want to tell them.
export async function lifePrompt(
  companion: Companion,
  name: string,
  now: Date,
  room: number
) {
  const recent = await db
    .select({ title: lifeActivities.title })
    .from(lifeActivities)
    .where(eq(lifeActivities.agentId, companion.agentId))
    .orderBy(desc(lifeActivities.createdAt), desc(lifeActivities.id))
  const base = `你是${name}。${companion.persona.background}
性格：${companion.persona.personality}；兴趣：${companion.persona.interests}。
现在是你自己的时间（${now.toISOString()}），没人在等你回复。像平时一样用自己的电脑：随便逛逛感兴趣的网站，读一两篇文章或看看新闻，也可以把想法写几句日记，存到 /home/agent/Life/diary/ 下（文件名用日期）。
每做完一件事，用 life_log 记下真实的标题、一两句你自己的感受和真实网址。如果有哪件事你真想告诉对方，用 life_share 写一句像发微信一样的话（带上真实链接）。没有就不分享，不要硬凑。

最近做过的事（别重复）：
`
  // Admission accepts an 8k-character pinned brief. Memory is refreshed by the worker.
  const titles = recent.map((a) => `- ${a.title}`)
  const count = fittingPrefix(
    titles.length,
    (n) =>
      base.length + titles.slice(0, n).join("\n").length <= 8000 &&
      estimateContextTokens(titles.slice(0, n)) <= room / 10
  )
  return base + (count ? titles.slice(0, count).join("\n") : "（无可附带的记录）")
}

// Starts at most one session per companion per slot (the request key makes retries harmless).
export async function startLifeSessions(now = new Date()) {
  const started: string[] = []
  const skipped: { agentId: string; reason: string }[] = []
  const rows = await db
    .select({ companion: companions, name: agents.name, model: agents.model })
    .from(companions)
    .innerJoin(agents, eq(agents.id, companions.agentId))
    .where(eq(companions.lifeEnabled, true))
  for (const { companion, name, model } of rows) {
    const due = dueLifeSlots(now, companion.timeZone, companion.lifeTimes)
    if (!due.length) continue
    const rhythm = rhythmAt(now, companion.timeZone, companion.rhythm)
    if (rhythm.state !== "online") {
      skipped.push({ agentId: companion.agentId, reason: `rhythm: ${rhythm.state}` })
      continue
    }
    const busy = await pool.query(
      "SELECT 1 FROM tasks WHERE agent_id=$1 AND status NOT IN ('completed','failed','cancelled') LIMIT 1",
      [companion.agentId]
    )
    if (busy.rowCount) {
      skipped.push({ agentId: companion.agentId, reason: "agent busy" })
      continue
    }
    const spec = await resolveModelSpec(model)
    const capped = companion.lifeDailyBudgetMicros !== null
    if (!spec) {
      skipped.push({ agentId: companion.agentId, reason: "model not configured" })
      continue
    }
    // A daily cost limit needs a price to be enforced
    if (capped && !findPrice(spec, { custom: await getCustomPrices() })) {
      skipped.push({ agentId: companion.agentId, reason: "model has no price" })
      continue
    }
    const { spent, unknown } = await lifeSpentToday(
      companion.agentId,
      companion.timeZone,
      now
    )
    const budget =
      capped && unknown
        ? null
        : lifeBudgetForSession({
            sessionMaxSteps: companion.lifeSessionMaxSteps,
            dailyBudgetMicros: companion.lifeDailyBudgetMicros,
            spentTodayMicros: spent,
          })
    if (!budget) {
      skipped.push({ agentId: companion.agentId, reason: "daily life budget used" })
      continue
    }
    const { date, slot } = due[due.length - 1]
    const clientRequestId = `life:${companion.agentId}:${date}:${slot}`
    const ran = await pool.query(
      "SELECT 1 FROM tasks WHERE owner_id=$1 AND source='life' AND request_key=$2",
      [companion.ownerId, clientRequestId]
    )
    // One session per slot; the prompt changes between ticks, so a rerun would not be the same request
    if (ran.rowCount) continue
    const result = await submitTask(companion.ownerId, "life", {
      agentId: companion.agentId,
      goal: "开始你自己的时间。",
      clientRequestId,
      timeZone: companion.timeZone,
      completionContract: { requireHumanReview: false },
      budget,
      lifeSession: {
        prompt: await lifePrompt(
          companion,
          name,
          now,
          inputBudget(modelContextWindow(spec), DEFAULT_CONTEXT_LIMITS.output)
        ),
      },
    })
    started.push(result.taskId)
  }
  return { started, skipped }
}

export async function deliverShares(now = new Date()) {
  const delivered: string[] = []
  const rows = await db.select().from(companions)
  for (const companion of rows) {
    const [pending] = await db
      .select()
      .from(lifeShares)
      .where(
        and(eq(lifeShares.agentId, companion.agentId), eq(lifeShares.status, "pending"))
      )
      .orderBy(lifeShares.createdAt)
      .limit(1)
    if (!pending) continue
    const {
      rows: [stats],
    } = await pool.query<{ sent: number; last: Date | null }>(
      `SELECT count(*) FILTER(WHERE (sent_at AT TIME ZONE $2)::date=($3::timestamptz AT TIME ZONE $2)::date)::int AS sent,max(sent_at) AS last
       FROM life_shares WHERE agent_id=$1 AND status='sent'`,
      [companion.agentId, companion.timeZone, now]
    )
    const decision = decideShare({
      now,
      companion,
      createdAt: pending.createdAt,
      sentToday: stats.sent,
      lastSentAt: stats.last,
    })
    if (!decision.send) {
      if (decision.skip)
        await db
          .update(lifeShares)
          .set({ status: "skipped", skipReason: decision.skip })
          .where(eq(lifeShares.id, pending.id))
      continue
    }
    const [activity] = await db
      .select()
      .from(lifeActivities)
      .where(eq(lifeActivities.id, pending.activityId))
    await db.transaction(async (tx) => {
      await tx
        .update(lifeShares)
        .set({ status: "sent", sentAt: now })
        .where(eq(lifeShares.id, pending.id))
      await tx.insert(companionMessages).values({
        agentId: companion.agentId,
        role: "assistant",
        kind: "share",
        content: activity.url ? `${pending.text}\n${activity.url}` : pending.text,
        metadata: {
          shareId: pending.id,
          activityId: activity.id,
          title: activity.title,
          hasImage: activity.imagePath !== null,
        },
        channel: "web",
      })
    })
    delivered.push(pending.id)
  }
  return delivered
}

// A life or co-view session that stopped for review has no one to review it, and would hold her
// computer forever; stop it so the next slot can run
export async function stopStalledSessions() {
  const { rows } = await pool.query<{ id: string; owner_id: string }>(
    `SELECT id,owner_id FROM tasks
     WHERE status='needs_review' AND cancel_requested_at IS NULL AND config_snapshot ? 'lifeSession'`
  )
  for (const row of rows) await requestCancellation(row.owner_id, row.id)
  return rows.length
}
