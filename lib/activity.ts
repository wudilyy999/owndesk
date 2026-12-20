import { z } from "zod"
import { listAgents } from "./agents"
import { ensureCompanion } from "./companion/store"
import { pool } from "@/db"
import { translatorFor, type Translate, LOCALES } from "./i18n/core"

type Bucket = "decide" | "watch" | "done"
type Item = {
  bucket: Bucket
  title: string
  href: string
  advice: string
  at: Date
  total: number
}

// Keep the same visibility rules as the task list. Routine plans belong to the
// single installation owner. Read current states, not an append-only copy.
export async function activityFor(owner: string, now = new Date(), expand?: string) {
  const { rows } = await pool.query<Item>(
    `
    WITH today AS (SELECT ($2::timestamptz AT TIME ZONE time_zone)::date AS day FROM owners WHERE user_id=$1),
    items AS (
      SELECT CASE WHEN status IN ('waiting_user','needs_review','failed') THEN 'decide'
                  WHEN status='completed' THEN 'done' ELSE 'watch' END bucket,
             left(goal,180) title,'/tasks?task='||id href,
             CASE status WHEN 'waiting_user' THEN '补充任务需要的信息'
               WHEN 'needs_review' THEN '检查上次操作的结果'
               WHEN 'failed' THEN '核对失败原因，再决定是否重试'
               WHEN 'completed' THEN '查看任务结果' WHEN 'queued' THEN '等待执行'
               WHEN 'verifying' THEN '正在核对成果' ELSE '正在执行' END advice,
             updated_at AS at, CASE WHEN status IN ('waiting_user','needs_review') THEN 0 ELSE 3 END priority
        FROM tasks WHERE owner_id=$1 AND config_snapshot->>'runtime' IS DISTINCT FROM 'fixture'
        AND NOT config_snapshot ? 'lifeSession' AND status<>'cancelled'
        AND (status NOT IN ('completed','failed') OR updated_at >= $2::timestamptz - interval '24 hours')
      UNION ALL
      SELECT CASE WHEN l.done THEN 'done' WHEN w.last_error IS NOT NULL OR plan.changed THEN 'decide'
                  WHEN plan.id IS NOT NULL AND (rr.status IS NULL OR rr.status IN ('queued','running')) THEN 'watch'
                  WHEN l.due_date<=day THEN 'decide' ELSE 'watch' END,
             l.title,'/library?entry='||l.id,
             CASE WHEN l.done THEN '查看跟进结果' WHEN w.last_error IS NOT NULL THEN '邮件同步异常，检查连接'
               WHEN plan.changed THEN '完成条件已变，请检查后重新保存计划。'
               WHEN rr.status IN ('queued','running') THEN '已交办跟进，正在处理'
               WHEN rr.id IS NOT NULL THEN '本次已交办，请核对跟进结果'
               WHEN plan.id IS NOT NULL THEN '到期仍未完成时自动交办'
               WHEN l.due_date<day THEN '已逾期，核对最新进展并跟进'
               WHEN l.due_date=day THEN '今天到期，核对最新进展'
               WHEN w.completion='quote' THEN '等待明确报价' WHEN w.completion='reply' THEN '等待新回复'
               WHEN w.completion='manual' THEN '跟踪中，完成后请手动标记' ELSE '查看跟进事项' END,
             l.updated_at,CASE WHEN l.due_date<day THEN 1 ELSE 2 END
        FROM library_entries l CROSS JOIN today LEFT JOIN library_mail_watches w ON w.entry_id=l.id
        LEFT JOIN LATERAL (
          SELECT r.id, r.watch_state->>'content' IS DISTINCT FROM coalesce(w.completion,'open') AS changed
          FROM routines r WHERE r.enabled AND r.deleted_at IS NULL AND l.due_date IS NOT NULL
          AND r.event_trigger->>'kind'='followup_due' AND r.event_trigger->>'entryId'=l.id
        ) plan ON true
        LEFT JOIN routine_runs rr ON rr.request_key='routine:'||plan.id||':event:followup:'||l.id||':'||l.due_date::text
       WHERE l.owner_id=$1 AND l.kind='followup' AND (NOT l.done OR l.updated_at >= $2::timestamptz - interval '24 hours')
      UNION ALL
      SELECT CASE status WHEN 'achieved' THEN 'done' WHEN 'budget_limited' THEN 'decide' ELSE 'watch' END,
             title,'/objectives#objective-'||id,
             CASE status WHEN 'achieved' THEN '查看已达成目标' WHEN 'budget_limited' THEN '目标达到限额，请检查计划' ELSE '查看目标进展' END,
             updated_at,4 FROM objectives WHERE owner_id=$1 AND (proposal_id IS NULL OR proposal_id NOT LIKE 'improvement:%')
          AND (status IN ('active','budget_limited') OR (status='achieved' AND updated_at >= $2::timestamptz - interval '24 hours'))
      UNION ALL
      SELECT CASE WHEN last_status='failed' OR (event_trigger->>'kind'='mailbox' AND last_error IS NOT NULL) THEN 'decide' ELSE 'watch' END,
             name,'/routines#routine-'||id, CASE WHEN event_trigger->>'kind'='mailbox' AND last_error IS NOT NULL THEN '邮件同步异常，检查连接'
               WHEN last_status='failed' THEN '上次运行失败，请检查计划'
               WHEN event_trigger IS NOT NULL THEN '等待事件触发' ELSE '按计划执行' END,coalesce(last_run_at,created_at),5
        FROM routines WHERE enabled AND deleted_at IS NULL AND EXISTS (SELECT 1 FROM today)
          AND event_trigger->>'kind' IS DISTINCT FROM 'followup_due'
    ), ranked AS (
      SELECT *, count(*) OVER (PARTITION BY bucket)::int total,
             row_number() OVER (PARTITION BY bucket ORDER BY CASE WHEN bucket='done' THEN 0 ELSE priority END,at DESC,href) AS rank
      FROM items
    ) SELECT bucket,title,href,advice,at,total FROM ranked WHERE rank<=10 OR bucket=$3 ORDER BY rank`,
    [owner, now, expand ?? null]
  )
  return {
    decide: rows.filter((r) => r.bucket === "decide"),
    watch: rows.filter((r) => r.bucket === "watch"),
    done: rows.filter((r) => r.bucket === "done"),
  }
}

export function briefText(items: Awaited<ReturnType<typeof activityFor>>, t: Translate) {
  const { decide, watch, done } = items
  const focus = decide[0]
  return [
    t(
      "待你决定 {0} 项，持续关注 {1} 项，过去 24 小时完成 {2} 项。",
      decide[0]?.total ?? 0,
      watch[0]?.total ?? 0,
      done[0]?.total ?? 0
    ),
    focus && t("建议先处理「{0}」：{1}。", focus.title, t(focus.advice)),
  ]
    .filter(Boolean)
    .join(" ")
}

const schedule = z.object({
  time: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/),
  locale: z.enum(LOCALES),
})
const briefKey = (owner: string) => "activity.brief." + owner
export async function briefSchedule(owner: string) {
  const { rows } = await pool.query("SELECT value FROM settings WHERE key=$1", [
    briefKey(owner),
  ])
  return rows.length ? schedule.parse(JSON.parse(rows[0].value)) : null
}
export async function saveBrief(owner: string, input: unknown) {
  if (input === null) {
    await pool.query("DELETE FROM settings WHERE key=$1", [briefKey(owner)])
    return
  }
  const plan = schedule.parse(input)
  const [agent] = await listAgents()
  if (!agent) throw new Error("Create an agent first")
  await ensureCompanion(owner, agent.id)
  await pool.query(
    `INSERT INTO settings(key,value,updated_at) VALUES($1,$2,now())
    ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=now()`,
    [briefKey(owner), JSON.stringify(plan)]
  )
}

export async function deliverBrief(now = new Date()) {
  // The first agent is the default chat. A stable message id makes restarts,
  // time changes and concurrent ticks safe without a separate delivery queue.
  const {
    rows: [due],
  } = await pool.query<{
    user_id: string
    agent_id: string
    message_id: string
    value: string
  }>(
    `
    WITH local AS MATERIALIZED (
      SELECT user_id,$1::timestamptz AT TIME ZONE time_zone AS stamp, s.value
      FROM owners JOIN settings s ON s.key='activity.brief.'||user_id
    ),due AS (SELECT user_id, 'activity-brief:'||user_id||':'||stamp::date::text message_id,value
      FROM local WHERE to_char(stamp,'HH24:MI')>=value::jsonb->>'time')
    SELECT due.*,c.agent_id FROM due JOIN companions c ON c.owner_id=due.user_id
      AND c.agent_id=(SELECT id FROM agents WHERE model IS DISTINCT FROM 'fixture/durable-report' ORDER BY created_at,id LIMIT 1)
      WHERE NOT EXISTS(SELECT 1 FROM companion_messages WHERE id=due.message_id)`,
    [now]
  )
  if (!due) return false
  const { locale } = schedule.parse(JSON.parse(due.value))
  const t = translatorFor(locale)
  const items = await activityFor(due.user_id, now)
  const text = t("每日简报") + " · " + briefText(items, t)
  const sent = await pool.query(
    `INSERT INTO companion_messages(id,agent_id,role,kind,content,metadata,channel,created_at)
    SELECT $1,$2,'assistant','objective_update',$3,'{"activityBrief":true}'::jsonb,'web',$4
    FROM settings WHERE key=$5 AND value=$6 ON CONFLICT(id) DO NOTHING`,
    [due.message_id, due.agent_id, text, now, briefKey(due.user_id), due.value]
  )
  return sent.rowCount === 1
}
