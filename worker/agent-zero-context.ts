import { randomUUID } from "node:crypto"
import { z } from "zod"
import { pool } from "@/db"
import type { Task } from "@/db/schema"
import { submitTask } from "@/lib/tasks"
import { requestCancellation } from "@/lib/task-control"
import { appendTaskSupplement } from "@/lib/task-supplements"
import { taskInputSchema } from "@/db/schema"

export type PluginContext = {
  id: string
  agentId: string
  parentTaskId: string
  name: string
  profile: string
  data: Record<string, unknown>
  taskId?: string
  threadId?: string
}
const key = (owner: string, id: string) => `plugins.agentZero.context.${owner}.${id}`
export async function pluginContext(
  owner: string,
  id: string
): Promise<PluginContext | undefined> {
  const row = (
    await pool.query("SELECT value FROM settings WHERE key=$1", [key(owner, id)])
  ).rows[0]
  const value = row ? JSON.parse(row.value) : undefined
  return value?.removed ? undefined : value
}
async function save(owner: string, value: PluginContext) {
  await pool.query(
    "INSERT INTO settings(key,value,updated_at) VALUES($1,$2,now()) ON CONFLICT(key) DO UPDATE SET value=$2,updated_at=now()",
    [key(owner, value.id), JSON.stringify(value)]
  )
}
async function guidePluginContext(
  task: Task,
  sequence: number,
  targetId: string,
  text: string,
  messageId?: string
) {
  const eventKey = `plugin-guide:${sequence}`
  const commandId =
    (
      await pool.query(
        "SELECT payload->>'commandId' AS id FROM task_events WHERE task_id=$1 AND key=$2",
        [task.id, eventKey]
      )
    ).rows[0]?.id ?? randomUUID()
  await (
    await import("@/lib/task-events")
  ).appendEvent(task.id, eventKey, "plugin_child_guided", {
    commandId,
    childTaskId: targetId,
  })
  return appendTaskSupplement(
    task.ownerId,
    targetId,
    { text, clientRequestId: commandId },
    messageId
  )
}
export async function pluginContextCall(
  task: Task,
  segment: number,
  sequence: number,
  method: string,
  params: Record<string, unknown>
) {
  if (method === "context.persist") {
    const id = z.string().parse(params.id),
      name = z.string().max(200).parse(params.name),
      data = z.record(z.string(), z.unknown()).parse(params.data)
    const context = await pluginContext(task.ownerId, id)
    if (context) {
      context.name = name
      context.data = data
      await save(task.ownerId, context)
      if (context.threadId)
        await pool.query("UPDATE threads SET title=$2 WHERE id=$1", [
          context.threadId,
          name,
        ])
      return { id, name }
    }
    const target = (
      await pool.query(
        "SELECT id,thread_id FROM tasks WHERE owner_id=$1 AND (id=$2 OR thread_id=$2) ORDER BY created_at DESC LIMIT 1",
        [task.ownerId, id]
      )
    ).rows[0]
    if (!target) throw new Error("Context does not belong to this owner")
    await pool.query(
      "INSERT INTO settings(key,value,updated_at) VALUES($1,$2,now()) ON CONFLICT(key) DO UPDATE SET value=$2,updated_at=now()",
      [`plugins.agentZero.contextData.${task.ownerId}.${id}`, JSON.stringify(data)]
    )
    if (target.thread_id)
      await pool.query("UPDATE threads SET title=$2 WHERE id=$1", [
        target.thread_id,
        name,
      ])
    return { id, name }
  }
  if (method === "context.message" || method === "context.topic") {
    const id = z.string().parse(params.id)
    const registered = await pluginContext(task.ownerId, id)
    const target = (
      await pool.query(
        "SELECT id,thread_id FROM tasks WHERE owner_id=$1 AND (id=$2 OR thread_id=$2) ORDER BY created_at DESC LIMIT 1",
        [task.ownerId, registered?.taskId ?? id]
      )
    ).rows[0]
    if (!target) throw new Error("Context does not belong to this owner")
    const { appendEvent } = await import("@/lib/task-events")
    const messageId =
      typeof params.messageId === "string"
        ? params.messageId
        : `plugin-topic-${task.id}-${sequence}`
    const role = z.enum(["user", "assistant"]).default("user").parse(params.role)
    const content =
      typeof params.content === "string"
        ? params.content
        : JSON.stringify(params.content ?? "")
    await appendEvent(
      target.id,
      `plugin-message:${messageId}:${params.channel ?? "visible"}`,
      method === "context.topic" ? "plugin_topic" : "plugin_context_message",
      {
        messageId,
        role,
        content,
        source: params.source ?? "plugin",
        channel: params.channel ?? "visible",
      }
    )
    if (target.thread_id && method === "context.message")
      await pool.query(
        "INSERT INTO messages(id,thread_id,role,parts,metadata,created_at) VALUES($1,$2,$3,$4,$5,now()) ON CONFLICT(id) DO NOTHING",
        [
          messageId,
          target.thread_id,
          role,
          JSON.stringify([{ type: "text", text: content }]),
          JSON.stringify({ source: "plugin", taskId: target.id }),
        ]
      )
    return { id: messageId, role, content }
  }
  if (method === "context.create") {
    const input = z
      .object({
        id: z
          .string()
          .regex(/^[A-Za-z0-9_-]+$/)
          .optional(),
        name: z.string().min(1).max(200),
        profile: z.string().max(100).default(""),
      })
      .parse(params)
    const id = input.id ?? `${task.id}-context-${sequence}`
    const prior = await pluginContext(task.ownerId, id)
    if (prior) return prior
    const client = await pool.connect()
    try {
      await client.query("BEGIN")
      const parent = (
        await client.query(
          "SELECT status,cancel_requested_at FROM tasks WHERE id=$1 FOR UPDATE",
          [task.id]
        )
      ).rows[0]
      if (parent.status !== "running" || parent.cancel_requested_at)
        throw new Error("Parent is no longer running")
      const agentId = randomUUID()
      await client.query(
        "INSERT INTO agents(id,name,role,instructions,model,glyph,created_at,updated_at) SELECT $2,$3,role,instructions,model,glyph,now(),now() FROM agents WHERE id=$1",
        [task.agentId, agentId, input.name]
      )
      const context: PluginContext = {
        id,
        agentId,
        parentTaskId: task.id,
        name: input.name,
        profile: input.profile,
        data: {},
      }
      await client.query(
        "INSERT INTO settings(key,value,updated_at) VALUES($1,$2,now())",
        [key(task.ownerId, id), JSON.stringify(context)]
      )
      await client.query("COMMIT")
      return context
    } catch (error) {
      await client.query("ROLLBACK")
      throw error
    } finally {
      client.release()
    }
  }
  const id = z.string().parse(params.id)
  const context = await pluginContext(task.ownerId, id)
  if (!context) {
    const own = (
      await pool.query(
        "SELECT id,agent_id,goal FROM tasks WHERE owner_id=$1 AND (id=$2 OR thread_id=$2) ORDER BY created_at DESC LIMIT 1",
        [task.ownerId, id]
      )
    ).rows[0]
    if (!own && method === "context.remove") {
      const removed = await pool.query("SELECT value FROM settings WHERE key=$1", [
        key(task.ownerId, id),
      ])
      if (removed.rowCount && JSON.parse(removed.rows[0].value).removed)
        return { removed: true, id }
    }
    if (!own) throw new Error("Context does not belong to this owner")
    const dataKey = `plugins.agentZero.contextData.${task.ownerId}.${id}`
    if (method === "context.get")
      return {
        id,
        name: own.goal,
        agentId: own.agent_id,
        data: JSON.parse(
          (await pool.query("SELECT value FROM settings WHERE key=$1", [dataKey])).rows[0]
            ?.value ?? "{}"
        ),
      }
    if (method === "context.data") {
      if (params.value)
        await pool.query(
          "INSERT INTO settings(key,value,updated_at) VALUES($1,$2,now()) ON CONFLICT(key) DO UPDATE SET value=$2,updated_at=now()",
          [dataKey, JSON.stringify(params.value)]
        )
      return JSON.parse(
        (await pool.query("SELECT value FROM settings WHERE key=$1", [dataKey])).rows[0]
          ?.value ?? "{}"
      )
    }
    if (method === "context.start" || method === "context.guide") {
      const message = z.string().trim().min(1).max(16000).parse(params.message)
      const state = (
        await pool.query("SELECT status,thread_id FROM tasks WHERE id=$1", [own.id])
      ).rows[0]
      if (!["completed", "failed", "cancelled"].includes(state.status)) {
        await guidePluginContext(
          task,
          sequence,
          own.id,
          message,
          typeof params.messageId === "string" ? params.messageId : undefined
        )
        return { id, taskId: own.id }
      }
      const submitted = await submitTask(
        task.ownerId,
        "plugin_child",
        taskInputSchema.parse({
          agentId: own.agent_id,
          threadId: state.thread_id,
          goal: message,
          clientRequestId: `plugin-route-${task.id}-${segment}-${sequence}`,
          budget: task.budget,
        }),
        {
          taskId: task.id,
          segmentNo: segment,
          contextId: id,
          messageId: typeof params.messageId === "string" ? params.messageId : undefined,
        }
      )
      return { id, taskId: submitted.taskId }
    }
    if (method === "context.status")
      return (
        await pool.query("SELECT status,result,error FROM tasks WHERE id=$1", [own.id])
      ).rows[0]
    if (method === "context.cancel") {
      await requestCancellation(task.ownerId, own.id)
      return { cancelled: true, taskId: own.id }
    }
    throw new Error("This operation requires a plugin-created child context")
  }
  if (method === "context.remove") {
    if (context.taskId) {
      const active = (
        await pool.query("SELECT status FROM tasks WHERE id=$1", [context.taskId])
      ).rows[0]
      if (!["completed", "failed", "cancelled"].includes(active.status))
        throw new Error("Finish or cancel this plugin context before removing it")
    }
    await save(task.ownerId, { ...context, removed: true } as PluginContext)
    return { removed: true, id }
  }
  if (method === "context.get") {
    const active = context.taskId
      ? (
          await pool.query(
            "SELECT status,result FROM tasks WHERE id=$1 AND owner_id=$2",
            [context.taskId, task.ownerId]
          )
        ).rows[0]
      : null
    return { ...context, status: active?.status ?? "idle", result: active?.result }
  }
  if (method === "context.data") {
    if (params.value) {
      context.data = z.record(z.string(), z.unknown()).parse(params.value)
      await save(task.ownerId, context)
    }
    return context.data
  }
  if (method === "context.start" || method === "context.guide") {
    const message = z.string().trim().min(1).max(16000).parse(params.message)
    const existing = context.taskId
      ? (
          await pool.query("SELECT status,cancel_requested_at FROM tasks WHERE id=$1", [
            context.taskId,
          ])
        ).rows[0]
      : null
    if (
      existing &&
      !["completed", "failed", "cancelled"].includes(existing.status) &&
      !existing.cancel_requested_at
    ) {
      await guidePluginContext(
        task,
        sequence,
        context.taskId!,
        message,
        typeof params.messageId === "string" ? params.messageId : undefined
      )
      return context
    }
    const submitted = await submitTask(
      task.ownerId,
      "plugin_child",
      taskInputSchema.parse({
        agentId: context.agentId,
        threadId: context.threadId,
        goal: message,
        clientRequestId: `plugin:${task.id}:${segment}:${sequence}`,
        budget: task.budget,
      }),
      {
        taskId: task.id,
        segmentNo: segment,
        contextId: context.id,
        messageId: typeof params.messageId === "string" ? params.messageId : undefined,
      }
    )
    context.taskId = submitted.taskId
    context.threadId = submitted.threadId ?? undefined
    await save(task.ownerId, context)
    return context
  }
  if (method === "context.cancel") {
    if (context.taskId) await requestCancellation(task.ownerId, context.taskId)
    return { cancelled: true, taskId: context.taskId }
  }
  if (method === "context.status") {
    return context.taskId
      ? (
          await pool.query(
            "SELECT status,result,error FROM tasks WHERE id=$1 AND owner_id=$2",
            [context.taskId, task.ownerId]
          )
        ).rows[0]
      : { status: "idle" }
  }
  throw new Error(`Unsupported context operation ${method}`)
}
