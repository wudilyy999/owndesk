import { randomUUID, createHash } from "node:crypto"
import { setTimeout as delay } from "node:timers/promises"
import { pool } from "@/db"
import { durableClient } from "@/lib/durable"
import { pluginOperationSchema } from "@/lib/agent-zero"
import { submitTask } from "@/lib/tasks"
import { taskInputSchema } from "@/db/schema"
import { HttpError } from "@/lib/errors"
import { z } from "zod"

export const pluginOperationRequestSchema = z.object({
  agentId: z.string().min(1).max(100),
  requestId: z
    .string()
    .uuid()
    .default(() => randomUUID()),
  operation: pluginOperationSchema,
})

export async function runPluginOperation(
  ownerId: string,
  raw: unknown,
  signal?: AbortSignal
) {
  const input = pluginOperationRequestSchema.parse(raw)
  const { pluginConfigCredentials } = await import("@/lib/agent-zero-secrets")
  const safe = pluginConfigCredentials(
    input.operation.input,
    `OPERATION_${input.requestId.replaceAll("-", "")}`
  )
  const digest = createHash("blake2b512")
    .update(
      JSON.stringify(input.operation.input, (_key, value) =>
        value && typeof value === "object" && !Array.isArray(value)
          ? Object.fromEntries(
              Object.keys(value)
                .sort()
                .map((key) => [key, value[key]])
            )
          : value
      )
    )
    .digest("hex")
  input.operation = {
    ...input.operation,
    input: safe.config,
    inputDigest: Object.keys(safe.secrets).length
      ? digest
      : (input.operation.inputDigest ?? digest),
  }
  if (input.operation.contextId) {
    const context = await pool.query(
      "SELECT id FROM tasks WHERE (id=$1 OR thread_id=$1) AND owner_id=$2",
      [input.operation.contextId, ownerId]
    )
    if (!context.rowCount)
      throw new HttpError(404, "Conversation does not belong to this owner")
  }
  const accepted = await submitTask(
    ownerId,
    "plugin_service",
    taskInputSchema.parse({
      agentId: input.agentId,
      goal: `Plugin ${input.operation.plugin}: ${input.operation.entry} ${input.operation.method ?? ""}`,
      clientRequestId: input.requestId,
      completionContract: { requireHumanReview: false },
      budget: {},
    }),
    undefined,
    input.operation,
    safe.secrets
  )
  const until = Date.now() + 610000
  while (Date.now() < until) {
    const task = (
      await pool.query(
        "SELECT status,result,error,active_segment FROM tasks WHERE id=$1 AND owner_id=$2",
        [accepted.taskId, ownerId]
      )
    ).rows[0]
    if (task.status === "completed") {
      const workflow = await (
        await durableClient()
      )
        .retrieveWorkflow(`${accepted.taskId}:${task.active_segment}`)
        .getStatus()
      if (workflow?.status === "SUCCESS")
        return { taskId: accepted.taskId, ...task.result.plugin }
    }
    if (["failed", "cancelled", "needs_review"].includes(task.status))
      throw new HttpError(
        409,
        `Plugin operation ${accepted.taskId}: ${task.error ?? task.status}`
      )
    await delay(100, undefined, { signal })
  }
  throw new HttpError(
    504,
    `Plugin operation ${accepted.taskId} is still pending; inspect its task status`
  )
}
