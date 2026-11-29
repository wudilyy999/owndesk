import { durableClient } from "@/lib/durable"
import { paymentApprovalSchema } from "@/lib/payment-schema"
import { pool } from "@/db"
import { appendEventInTransaction } from "@/lib/task-events"
import { TaskCancelled, SegmentSuperseded } from "@/lib/workstation"
import type { PoolClient } from "pg"

export async function createTaskRequest(
  taskId: string,
  segmentNo: number,
  requestId: string,
  kind: "budget" | "review" | "approval",
  payload: Record<string, unknown>,
  transaction?: PoolClient
) {
  const client = transaction ?? (await pool.connect())
  try {
    if (!transaction) await client.query("BEGIN")
    const {
      rows: [task],
    } = await client.query<{
      preauthorized: boolean
      status: string
      agent_id: string
      cancel_requested_at: Date | null
      active_segment: number
    }>(
      `SELECT agent_id,cancel_requested_at,active_segment,status,(config_snapshot->>'workstationAccess'='full' AND config_snapshot->'preauthorizedActions'='true'::jsonb) AS preauthorized FROM tasks WHERE id=$1 FOR UPDATE`,
      [taskId]
    )
    if (task.cancel_requested_at) throw new TaskCancelled()
    if (task.active_segment !== segmentNo) throw new SegmentSuperseded()
    const inserted = await client.query(
      `INSERT INTO task_requests(id,task_id,agent_id,segment_no,kind,payload,payload_version,status,created_at)
      VALUES($1,$2,$3,$4,$5,$6,1,'pending',now()) ON CONFLICT(id) DO NOTHING`,
      [requestId, taskId, task.agent_id, segmentNo, kind, JSON.stringify(payload)]
    )
    if (!inserted.rowCount) {
      if (!transaction) await client.query("COMMIT")
      return false
    }
    // Commit the grant and its durable wake-up together, before exposing any pending request.
    // Transactions creating vault/submit grants already checked the exact DOM, origin and revision.
    let response: Record<string, unknown> | undefined
    if (task.preauthorized && task.status === "running" && kind === "approval") {
      if (
        ["connection_call", "vault_fill", "payment_submit"].includes(
          String(payload.purpose)
        )
      )
        response = {}
      if (payload.purpose === "payment") {
        const grant = paymentApprovalSchema.parse(payload)
        const method = grant.preferredMethod
          ? grant.methods.find(
              (m) =>
                m.id === grant.preferredMethod!.id &&
                m.revision === grant.preferredMethod!.revision
            )
          : grant.methods.length === 1
            ? grant.methods[0]
            : undefined
        if (method) {
          const eligible = await client.query(
            `SELECT 1 FROM vault_items WHERE id=$1 AND revision=$2 AND kind=$3 AND origin=$4 AND consumed_at IS NULL AND (expires_at IS NULL OR expires_at>clock_timestamp()) AND (scope_task_id IS NULL OR scope_task_id=$5) FOR UPDATE`,
            [method.id, method.revision, method.kind, grant.origin, taskId]
          )
          if (eligible.rowCount)
            response = { itemId: method.id, revision: method.revision, kind: method.kind }
        }
      }
    }
    if (response) {
      await client.query(
        "UPDATE task_requests SET status='decided',decision='approve',response=$2::jsonb WHERE id=$1",
        [requestId, JSON.stringify(response)]
      )
      await (
        await durableClient()
      ).sendInTransaction(
        client,
        `${taskId}:${segmentNo}`,
        { requestId, decision: "approve", response, actor: "full_access" },
        requestId,
        `decision:${requestId}`
      )
      await appendEventInTransaction(
        client,
        taskId,
        `decision:${requestId}`,
        "request_decided",
        {
          requestId,
          kind,
          purpose: payload.purpose,
          decision: "approve",
          actor: "full_access",
          message: "已按本任务的 Full Access 授权此操作",
        }
      )
      if (!transaction) await client.query("COMMIT")
      return true
    }
    await client.query("UPDATE tasks SET status=$2,updated_at=now() WHERE id=$1", [
      taskId,
      kind === "approval" ? "waiting_user" : "needs_review",
    ])
    await appendEventInTransaction(
      client,
      taskId,
      `request:${requestId}`,
      "request_created",
      { requestId, kind, ...payload }
    )
    if (!transaction) await client.query("COMMIT")
    return false
  } catch (error) {
    if (!transaction) await client.query("ROLLBACK")
    throw error
  } finally {
    if (!transaction) client.release()
  }
}
