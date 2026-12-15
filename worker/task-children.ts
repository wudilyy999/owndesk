import { randomUUID } from "node:crypto"
import type { LanguageModel, ModelMessage } from "ai"
import { z } from "zod"
import { HttpError } from "@/lib/errors"
import { appendTaskSupplement } from "@/lib/task-supplements"
import { childCommand } from "@/lib/agent/team-tools"
import { tasks } from "@/db/schema"
import { and, eq } from "drizzle-orm"
import { db, pool } from "@/db"
import type { Speaker, TeamReport } from "@/lib/teams"
import type { Task } from "@/db/schema"
import { agentTurn } from "@/lib/agent/turn"
import { analysisAssignment, childHandle } from "@/lib/agent/team-tools"
import { readResult } from "@/lib/agent/read-result"
import { redactSecrets } from "@/lib/redact-secrets"
import { withdrawnMemory } from "@/lib/companion/forgotten"
import { analystHistory, analystInstructions } from "@/lib/agent/analyst-history"
import { createModel, modelContextWindow } from "@/lib/providers/registry"
import { findPrice } from "@/lib/providers/pricing"
import { getCustomPrices, monthlyBlock, monthlyUsage } from "@/lib/spend"
import { finishAttempt } from "@/lib/model-attempt"
import { appendEvent, appendEventInTransaction } from "@/lib/task-events"
import { trackActivity } from "./activity"

// One worker holds the installation lease. Only cancellation and live waits are in memory;
// admission, identity, accounting and the final answer survive a worker replacement.
const live = new Map<
  string,
  { task: string; segment: number; stop: AbortController; done: Promise<void> }
>()
const childrenSQL = `SELECT s.payload || COALESCE(r.payload,'{}'::jsonb) || jsonb_build_object('costMicros',COALESCE(a.reconciled_cost_micros,a.cost_micros)::text) AS child
 FROM task_events s LEFT JOIN task_events r ON r.task_id=s.task_id AND r.key='child-result:'||(s.payload->>'id')
 LEFT JOIN task_model_attempts a ON a.id=(s.payload->>'attempt')::bigint
 WHERE s.task_id=$1 AND s.type='child_started' AND (s.payload->>'segment')::int=$2`
async function children(task: string, segment: number, id?: string) {
  return (
    await pool.query<{ child: Record<string, unknown> }>(
      childrenSQL + (id ? " AND s.payload->>'id'=$3" : "") + " ORDER BY s.seq",
      id ? [task, segment, id] : [task, segment]
    )
  ).rows.map((r) => r.child)
}
function modelReceipt(row: Record<string, unknown>) {
  const copy = { ...row }
  delete copy.sourceSlices
  return copy
}
async function seal(task: string, id: string, status: string, detail: string) {
  await appendEvent(task, "child-result:" + id, "child_result", {
    id,
    status,
    detail,
    message: detail,
  })
}
export async function recoverTaskChildren() {
  await (await import("@/lib/evolution/lab-child-control")).recoverLabChildren()
  await pool.query(
    `UPDATE task_model_attempts a SET status='unknown',finished_at=now(),error='Worker stopped during child request'
     WHERE a.status='pending' AND EXISTS(SELECT 1 FROM task_events e WHERE e.task_id=a.task_id
       AND e.type='child_started' AND e.payload->>'attempt'=a.id::text)`
  )
  const { rows } = await pool.query(
    `SELECT s.task_id,s.payload->>'id' AS id FROM task_events s WHERE s.type='child_started' AND NOT EXISTS(SELECT 1 FROM task_events r WHERE r.task_id=s.task_id AND r.key='child-result:'||(s.payload->>'id'))`
  )
  for (const row of rows)
    await seal(
      row.task_id,
      row.id,
      "interrupted",
      "Worker 重启时未取得完整报告；未重复调用模型。"
    )
}
export async function settleSegmentChildren(task: string, segment: number) {
  await Promise.all(
    [...live.values()]
      .filter((c) => c.task === task && c.segment === segment)
      .map((c) => c.done)
  )
}
export async function closeSegmentChildren(task: string, segment: number) {
  const group = [...live.values()].filter((c) => c.task === task && c.segment === segment)
  for (const c of group) c.stop.abort()
  await Promise.all(group.map((c) => c.done))
}
export async function taskChildTool(
  task: Pick<Task, "id" | "ownerId" | "agentId" | "configSnapshot">,
  segment: number,
  action: number,
  name: string,
  raw: Record<string, unknown>,
  history: ModelMessage[],
  modelFor: (spec: string) => Promise<LanguageModel> = createModel,
  revision?: {
    id: string
    thread: string
    requestId: string
    action: "guide" | "fork"
    previous: ModelMessage[]
    sources: { id: string; text: string }[]
  },
  panel?: {
    speaker: Speaker
    stage: TeamReport["stage"]
    sources: { id: string; text: string }[]
  }
): Promise<Record<string, unknown>> {
  if (name === "list_subagents")
    return { children: (await children(task.id, segment)).map(modelReceipt) }
  if (name !== "spawn_agent") {
    const { id } = childHandle.parse(raw)
    const [found] = await children(task.id, segment, id)
    if (!found) return { error: "Unknown child in this task segment" }
    const running = live.get(id)
    if (name === "close_agent") running?.stop.abort()
    if (running) await running.done
    if (name === "wait_agent") {
      let latest = id
      for (;;) {
        const turns = await children(task.id, segment)
        const next = turns.find((c) => c.previous === latest && c.command === "guide")
        if (!next) return modelReceipt(turns.find((c) => c.id === latest)!)
        latest = String(next.id)
        await live.get(latest)?.done
      }
    }
    return modelReceipt((await children(task.id, segment, id))[0])
  }
  const job = analysisAssignment.parse(raw),
    spec = panel?.speaker.model ?? task.configSnapshot.model,
    key = panel
      ? `team:${segment}:${action}:${panel.stage}`
      : revision
        ? `child-command:${revision.requestId}`
        : `child-start:${segment}:${action}`
  const clean = await withdrawnMemory(task.agentId)
  const brief = redactSecrets(clean.text(job.brief))
  const sources: { id: string; text: string }[] = []
  for (const id of new Set(job.receipts)) {
    const entry = readResult(history, { id, limit: 2400 })
    if ("error" in entry) return { error: entry.error }
    sources.push({ id, text: clean.text(entry.text!) })
  }
  if (panel)
    for (const source of panel.sources)
      sources.push({ id: source.id, text: redactSecrets(clean.text(source.text)) })
  if (revision)
    sources.push(...revision.sources.map((s) => ({ ...s, text: clean.text(s.text) })))
  let messages: ModelMessage[]
  try {
    messages = analystHistory(
      spec,
      [
        ...clean.messages(panel ? history : (revision?.previous ?? [])),
        { role: "user", content: JSON.stringify({ brief, sources }) },
      ],
      modelContextWindow(spec)
    )
  } catch (e) {
    return { error: e instanceof Error ? e.message : "无法构造上下文" }
  }
  const id = randomUUID(),
    client = await pool.connect()
  let attempt: string
  let price: ReturnType<typeof findPrice>
  try {
    await client.query("BEGIN")
    await client.query("SELECT pg_advisory_xact_lock(71261206)")
    const {
      rows: [parent],
    } = await client.query(
      "SELECT active_segment,status,cancel_requested_at,budget FROM tasks WHERE id=$1 AND owner_id=$2 FOR UPDATE",
      [task.id, task.ownerId]
    )
    const {
      rows: [prior],
    } = await client.query(
      "SELECT payload FROM task_events WHERE task_id=$1 AND key=$2",
      [task.id, key]
    )
    if (prior) {
      await client.query("COMMIT")
      if (
        revision &&
        (prior.payload.previous !== revision.id ||
          prior.payload.command !== revision.action ||
          prior.payload.brief !== brief)
      )
        throw new HttpError(409, "该请求编号已用于其他指令")
      return modelReceipt(prior.payload)
    }
    if (
      !parent ||
      parent.active_segment !== segment ||
      parent.status !== "running" ||
      parent.cancel_requested_at
    ) {
      await client.query("COMMIT")
      return { error: "Parent is no longer running this segment" }
    }
    if (revision?.action === "guide") {
      const advanced = await client.query(
        "SELECT 1 FROM task_events WHERE task_id=$1 AND type='child_started' AND payload->>'previous'=$2 AND payload->>'command'='guide'",
        [task.id, revision.id]
      )
      if (advanced.rowCount) {
        await client.query("COMMIT")
        return { error: "该轮已有新回复；请在最新一轮继续，或从旧轮分叉。" }
      }
    }
    price = findPrice(spec, { custom: await getCustomPrices(client) })
    const month = await monthlyUsage(task.ownerId, client)
    const {
      rows: [u],
    } = await client.query(
      `SELECT count(*) FILTER(WHERE segment_no<0 AND NOT EXISTS(SELECT 1 FROM task_model_decisions d WHERE d.task_id=task_model_attempts.task_id AND d.segment_no=task_model_attempts.segment_no AND d.decision_no=task_model_attempts.decision_no))::int + (SELECT count(*)::int FROM task_model_decisions WHERE task_id=$1 AND status IN ('succeeded','pending')) AS steps, count(*) FILTER(WHERE status='pending' AND segment_no<0)::int AS active, count(*) FILTER(WHERE COALESCE(cost_micros,reconciled_cost_micros) IS NULL)::int AS unknown,COALESCE(sum(COALESCE(cost_micros,reconciled_cost_micros)),0)::text AS spent FROM task_model_attempts WHERE task_id=$1`,
      [task.id]
    )
    // Keep one decision for the lead to collect the reports. Use the same admission lock as worker/model.
    const block =
      monthlyBlock(month, price) ||
      (month.budgetMicros !== null && price?.kind !== "local" && month.pendingPaid > 0
        ? "Wait for the pending paid request"
        : null) ||
      (u.active >= 3 ? "Collect outstanding children first" : null) ||
      (parent.budget.maxSteps != null &&
      u.steps + (panel ? 0 : 1) >= parent.budget.maxSteps
        ? "Insufficient remaining task steps"
        : null) ||
      (parent.budget.maxCostMicros != null &&
      (!price ||
        u.unknown ||
        Number(u.spent) >= parent.budget.maxCostMicros ||
        u.active > 0)
        ? "Task cost allowance unavailable"
        : null)
    if (block) {
      await client.query("COMMIT")
      return { error: block }
    }
    if (revision || panel)
      action = -(
        await client.query("SELECT next_event_seq+1 AS n FROM tasks WHERE id=$1", [
          task.id,
        ])
      ).rows[0].n
    // Negative segment numbers reserve a separate attempt namespace for advisor calls.
    const {
      rows: [row],
    } = await client.query(
      `INSERT INTO task_model_attempts(task_id,segment_no,decision_no,attempt_no,model,status,price_snapshot,cost_micros,started_at) VALUES($1,$2,$3,1,$4,'pending',$5,$6,now()) RETURNING id::text`,
      [
        task.id,
        -segment,
        action,
        spec,
        JSON.stringify(price),
        price?.kind === "local" ? 0 : null,
      ]
    )
    attempt = row.id
    await appendEventInTransaction(client, task.id, key, "child_started", {
      id,
      segment,
      status: "running",
      brief,
      thread: revision?.action === "guide" ? revision.thread : id,
      previous: revision?.id,
      command: revision?.action ?? "spawn",
      model: spec,
      ...(panel
        ? {
            teamStage: panel.stage,
            agentId: panel.speaker.id,
            speaker: panel.speaker.name,
          }
        : {}),
      permissions: ["read_selected_receipts"],
      sourceSlices: sources,
      receipts: sources.map((s) => s.id),
      attempt,
      message: brief,
    })
    await client.query("COMMIT")
  } catch (error) {
    await client.query("ROLLBACK")
    throw error
  } finally {
    client.release()
  }
  const stop = new AbortController()
  const done = (async () => {
    let detail: string, status: string
    let usage: { input: number; output: number; cached?: number } | null = null
    try {
      const result = await trackActivity(task.id, async (signal) =>
        agentTurn({
          model: await modelFor(spec),
          instructions: analystInstructions,
          maxOutputTokens: 1600,
        }).generate({
          messages,
          abortSignal: AbortSignal.any([signal, stop.signal, AbortSignal.timeout(90000)]),
        })
      )
      if (
        result.totalUsage.inputTokens !== undefined &&
        result.totalUsage.outputTokens !== undefined
      )
        usage = {
          input: result.totalUsage.inputTokens,
          output: result.totalUsage.outputTokens,
          cached: result.totalUsage.inputTokenDetails.cacheReadTokens,
        }
      detail = redactSecrets(result.text).trim().slice(0, 6000)
      status = stop.signal.aborted ? "cancelled" : detail ? "completed" : "failed"
      if (status === "cancelled") detail = "已取消"
      else if (!detail) detail = "子助手未返回报告。"
    } catch {
      status =
        stop.signal.aborted ||
        (await pool.query("SELECT cancel_requested_at FROM tasks WHERE id=$1", [task.id]))
          .rows[0]?.cancel_requested_at
          ? "cancelled"
          : "failed"
      detail = status === "cancelled" ? "已取消" : "未取得模型回复；费用以请求记录为准。"
    }
    const connection = await pool.connect()
    try {
      await connection.query("BEGIN")
      await finishAttempt(attempt, price, usage, usage ? undefined : detail, connection)
      await appendEventInTransaction(
        connection,
        task.id,
        "child-result:" + id,
        "child_result",
        {
          id,
          status,
          detail,
          message: detail,
          costMicros: (
            await connection.query(
              "SELECT cost_micros::text AS cost FROM task_model_attempts WHERE id=$1",
              [attempt]
            )
          ).rows[0].cost,
        }
      )
      await connection.query("COMMIT")
    } catch (e) {
      await connection.query("ROLLBACK")
      throw e
    } finally {
      connection.release()
    }
  })().finally(() => live.delete(id))
  live.set(id, { task: task.id, segment, stop, done })
  void done.catch(() => console.error("Could not persist child report", id))
  return { id, status: "running", receipts: sources.map((s) => s.id) }
}
export async function ownerChildControl(
  owner: string,
  raw: unknown,
  modelFor: (spec: string) => Promise<LanguageModel> = createModel
) {
  const { taskId } = z.object({ taskId: z.string().min(1).max(120) }).parse(raw)
  const cmd = childCommand.parse(raw)
  const [task] = await db
    .select()
    .from(tasks)
    .where(and(eq(tasks.id, taskId), eq(tasks.ownerId, owner)))
  if (!task) throw new HttpError(404, "任务不存在")
  if (task.source === "improvement")
    return (await import("@/lib/evolution/lab-child-control")).labOwnerControl(
      task.id,
      cmd
    )
  const rows = await children(task.id, task.activeSegment)
  const byId = new Map(rows.map((r) => [String(r.id), r]))
  const source = byId.get(cmd.id)
  if (!source) throw new HttpError(404, "本轮没有这个子任务")
  if (cmd.action === "cancel") {
    live.get(cmd.id)?.stop.abort()
    return { id: cmd.id, status: "requested" }
  }
  if (cmd.action === "select") {
    if (source.status !== "completed") throw new HttpError(409, "只能采用已完成的报告")
    return appendTaskSupplement(owner, taskId, {
      text: `主人选用子助手 ${cmd.id} 的报告：\n${source.detail}`,
      clientRequestId: cmd.requestId,
    })
  }
  if (source.teamStage) throw new HttpError(409, "请在原团队会话继续讨论")
  const previous: ModelMessage[] = []
  let at: Record<string, unknown> | undefined = source
  while (at) {
    const turn: ModelMessage[] = [{ role: "user", content: String(at.brief) }]
    if (at.status === "completed")
      turn.push({ role: "assistant", content: String(at.detail) })
    previous.unshift(...turn)
    at = byId.get(String(at.previous))
  }
  const result = await taskChildTool(
    task,
    task.activeSegment,
    0,
    "spawn_agent",
    { brief: cmd.text },
    [],
    modelFor,
    {
      id: cmd.id,
      thread: String(source.thread ?? source.id),
      requestId: cmd.requestId,
      action: cmd.action,
      previous,
      sources: z
        .array(z.object({ id: z.string(), text: z.string() }))
        .parse(source.sourceSlices ?? []),
    }
  )
  if ("error" in result) throw new HttpError(409, String(result.error))
  if (cmd.action === "guide") live.get(cmd.id)?.stop.abort()
  return result
}
