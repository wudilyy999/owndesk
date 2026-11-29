import { pool } from "@/db"
import { HttpError } from "@/lib/errors"
import { appendEvent } from "@/lib/task-events"
import type { ChildJob, ChildResult } from "./subagents"
import type { z } from "zod"
import type { childCommand } from "@/lib/agent/team-tools"
const active = new Map<string, { task: string; stop: AbortController }>()
export async function trackedLabChild(
  task: string,
  model: string,
  job: ChildJob,
  signal: AbortSignal,
  run: (signal: AbortSignal) => Promise<ChildResult>
) {
  const stop = new AbortController()
  active.set(job.id, { task, stop })
  try {
    await appendEvent(task, "lab-child:" + job.id, "lab_child_started", {
      id: job.id,
      model,
      brief: job.brief,
      role: job.role,
      receipts: job.files,
      revision: job.revision,
    })
    let result: ChildResult
    try {
      result = await run(AbortSignal.any([signal, stop.signal]))
    } catch (e) {
      if (!stop.signal.aborted && !signal.aborted) throw e
      result = { status: "cancelled", detail: "已取消" }
    }
    await appendEvent(task, "lab-result:" + job.id, "lab_child_result", {
      id: job.id,
      status: result.status,
      detail: result.status === "completed" ? result.report.summary : result.detail,
      ...(result.status === "completed" ? { commit: result.commit } : {}),
    })
    return result
  } catch (e) {
    await appendEvent(task, "lab-result:" + job.id, "lab_child_result", {
      id: job.id,
      status: "failed",
      detail: "子任务未完成",
    })
    throw e
  } finally {
    active.delete(job.id)
  }
}
export async function labNotes(task: string, id: string, after: number) {
  return (
    await pool.query<{ seq: number; text: string }>(
      "SELECT seq,payload->>'text' AS text FROM task_events WHERE task_id=$1 AND type='lab_child_note' AND payload->>'id'=$2 AND seq>$3 ORDER BY seq",
      [task, id, after]
    )
  ).rows
}
export async function labOwnerControl(task: string, cmd: z.infer<typeof childCommand>) {
  const entry = active.get(cmd.id)
  if (!entry || entry.task !== task) throw new HttpError(409, "此源码子助手没有在运行")
  if (cmd.action === "cancel") {
    entry.stop.abort()
    return { status: "requested" }
  }
  if (cmd.action !== "guide") throw new HttpError(409, "可从已完成的候选轮次分叉")
  const seq = await appendEvent(task, "lab-note:" + cmd.requestId, "lab_child_note", {
    id: cmd.id,
    text: cmd.text,
    message: cmd.text,
  })
  return { seq }
}
export async function recoverLabChildren() {
  const { rows } = await pool.query(
    `SELECT s.task_id,s.payload->>'id' AS id FROM task_events s WHERE s.type='lab_child_started' AND NOT EXISTS(SELECT 1 FROM task_events r WHERE r.task_id=s.task_id AND r.key='lab-result:'||(s.payload->>'id'))`
  )
  for (const r of rows)
    await appendEvent(r.task_id, "lab-result:" + r.id, "lab_child_result", {
      id: r.id,
      status: "interrupted",
      detail: "Worker 重启，未重放未完成的子任务。",
    })
}
