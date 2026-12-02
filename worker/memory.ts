// Note operations adapted from the pinned MIT upstream's memory tools. The event is an atomic
// business receipt, so a missing workflow checkpoint cannot repeat a mutation.
import { randomUUID } from "node:crypto"
import { pool } from "@/db"
import { appendEventInTransaction } from "@/lib/task-events"
import { TaskCancelled, SegmentSuperseded, WorkspacePaused } from "@/lib/workstation"
import type { ActionResult } from "./actions"

export async function executeMemoryTool(
  taskId: string,
  segmentNo: number,
  actionNo: number,
  name: "memory_write" | "memory_forget" | "memory_update",
  input: Record<string, unknown>,
  epoch: number,
  plugin?: { key: string; id: string; metadata?: Record<string, unknown> }
): Promise<ActionResult> {
  const client = await pool.connect()
  const key = plugin?.key ?? `memory:${segmentNo}:${actionNo}`
  try {
    await client.query("BEGIN")
    const {
      rows: [task],
    } = await client.query<{
      agent_id: string
      cancel_requested_at: Date | null
      active_segment: number
    }>(
      "SELECT agent_id,cancel_requested_at,active_segment FROM tasks WHERE id=$1 FOR UPDATE",
      [taskId]
    )
    if (task.cancel_requested_at) throw new TaskCancelled()
    const previous = await client.query<{
      payload: { result: { ok: boolean; output: Record<string, unknown> } }
    }>("SELECT payload FROM task_events WHERE task_id=$1 AND key=$2", [taskId, key])
    if (previous.rowCount) {
      await client.query("COMMIT")
      return previous.rows[0].payload.result
    }
    if (task.active_segment !== segmentNo) throw new SegmentSuperseded()
    const {
      rows: [control],
    } = await client.query<{
      epoch: number
      mode: string
      desired_mode: string | null
      active_task_id: string
    }>(
      "SELECT epoch,mode,desired_mode,active_task_id FROM workstation_control WHERE agent_id=$1 FOR UPDATE",
      [task.agent_id]
    )
    if (
      control.mode !== "agent" ||
      control.desired_mode ||
      control.active_task_id !== taskId
    )
      throw new WorkspacePaused()
    if (control.epoch !== epoch) {
      await client.query("COMMIT")
      return {
        ok: false,
        stale: true,
        output: { error: "Control changed after the model decided. Observe again." },
      }
    }
    const changeId = randomUUID()
    let result: { ok: boolean; output: Record<string, unknown> }
    if (name === "memory_write") {
      const id = randomUUID(),
        content = String(input.note)
      await client.query(
        `WITH note AS (INSERT INTO memories(id,agent_id,content,created_at) VALUES($1,$2,$3,now()) RETURNING *)
         INSERT INTO memory_changes(id,agent_id,memory_id,op,actor,origin,after,created_at)
         SELECT $4,agent_id,id,'add','model','task',jsonb_build_object('content',content,'source',source,'status',status,'createdAt',created_at,'kind',kind),now() FROM note`,
        [id, task.agent_id, content, changeId]
      )
      result = { ok: true, output: { id, saved: content } }
    } else if (name === "memory_update") {
      const updated = await client.query(
        `WITH prior AS (SELECT * FROM memories WHERE id=$1 AND agent_id=$2 FOR UPDATE),
         changed AS (UPDATE memories SET content=$3,updated_at=clock_timestamp() WHERE id IN(SELECT id FROM prior) RETURNING *)
         INSERT INTO memory_changes(id,agent_id,memory_id,op,actor,origin,before,after,created_at)
         SELECT $4,prior.agent_id,prior.id,'update','model','task',
          jsonb_build_object('content',prior.content,'source',prior.source,'status',prior.status,'createdAt',prior.created_at,'kind',prior.kind,'summaryId',prior.summary_id),
          jsonb_build_object('content',changed.content,'source',changed.source,'status',changed.status,'createdAt',changed.created_at,'kind',changed.kind,'summaryId',changed.summary_id),now()
         FROM prior JOIN changed USING(id) RETURNING memory_id`,
        [input.id, task.agent_id, String(input.note), changeId]
      )
      result = updated.rowCount
        ? { ok: true, output: { id: input.id, saved: input.note } }
        : { ok: false, output: { error: "No note with that id belongs to this agent." } }
    } else {
      const removed = await client.query(
        `WITH removed AS (DELETE FROM memories WHERE id=$1 AND agent_id=$2 RETURNING *)
         INSERT INTO memory_changes(id,agent_id,memory_id,op,actor,origin,before,created_at)
         SELECT $3,agent_id,id,'delete','model','task',jsonb_build_object('content',content,'source',source,'status',status,'createdAt',created_at,'kind',kind,'topic',topic,'summaryId',summary_id,'covers',ARRAY(SELECT m.id FROM memories m WHERE m.summary_id=removed.id ORDER BY m.created_at,m.id)),now() FROM removed RETURNING memory_id`,
        [input.id, task.agent_id, changeId]
      )
      result = removed.rowCount
        ? { ok: true, output: { forgotten: input.id } }
        : { ok: false, output: { error: "No note with that id belongs to this agent." } }
    }
    if (plugin && result.ok) {
      const id = result.output.id ?? input.id
      if (name !== "memory_forget" && plugin.metadata)
        await client.query(
          "INSERT INTO settings(key,value,updated_at) VALUES($1,$2,now()) ON CONFLICT(key) DO UPDATE SET value=$2,updated_at=now()",
          [
            `plugins.agentZero.memory.${task.agent_id}.${id}`,
            JSON.stringify(plugin.metadata),
          ]
        )
      await client.query(
        "UPDATE memory_changes SET origin=$2 WHERE id=$1 AND agent_id=$3 AND origin='task'",
        [changeId, `plugin:${plugin.id}`, task.agent_id]
      )
    }
    await appendEventInTransaction(client, taskId, key, "memory_changed", {
      tool: name,
      result,
    })
    await client.query("COMMIT")
    return result
  } catch (error) {
    await client.query("ROLLBACK")
    throw error
  } finally {
    client.release()
  }
}
