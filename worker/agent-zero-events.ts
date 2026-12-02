import { pool } from "@/db"
import type { Task } from "@/db/schema"
import { executeAgentZeroOperation } from "./agent-zero"
import { appendEvent } from "@/lib/task-events"
import type { ModelMessage } from "ai"

export async function pluginEvent(
  task: Task,
  segment: number,
  key: string,
  point: string,
  input: Record<string, unknown>,
  epoch: number
) {
  let values = input
  for (const reference of task.configSnapshot.agentZeroPlugins ?? []) {
    if (reference.runtime !== 3 || !reference.extensionPoints?.includes(point)) continue
    const eventKey = `plugin-extension:${segment}:${key}:${reference.id}`
    await appendEvent(task.id, eventKey, "plugin_extension_started", {
      plugin: reference.id,
      point,
    })
    const seq = (
      await pool.query("SELECT seq FROM task_events WHERE task_id=$1 AND key=$2", [
        task.id,
        eventKey,
      ])
    ).rows[0].seq
    const result = await executeAgentZeroOperation(
      task,
      segment,
      -1000000 - seq,
      {
        plugin: reference.id,
        kind: "event",
        entry: point,
        input: values,
        contextId: task.configSnapshot.pluginContextId ?? task.threadId ?? task.id,
      },
      epoch
    )
    if (!result.ok || result.needsReview || result.stale)
      throw new Error(
        String(
          result.output.error ??
            result.output.message ??
            result.needsReview ??
            "Plugin event failed"
        )
      )
    values = (result.output.additional as { event: Record<string, unknown> }).event
  }
  return values
}

export async function pluginPrompt(
  task: Task,
  segment: number,
  decision: number,
  history: ModelMessage[],
  epoch: number
) {
  const original = [String(history[0].content)]
  const value = await pluginEvent(
    task,
    segment,
    `prompt-${decision}`,
    "system_prompt",
    { system_prompt: original },
    epoch
  )
  return value.system_prompt as string[]
}

export async function pluginUserMessage(task: Task) {
  const last = (
    await pool.query(
      "SELECT seq,payload->>'text' AS text,payload->>'pluginMessageId' AS message_id FROM task_events WHERE task_id=$1 AND type='owner_supplement' ORDER BY seq DESC LIMIT 1",
      [task.id]
    )
  ).rows[0]
  return {
    id: last
      ? (last.message_id ?? `${task.id}-supplement-${last.seq}`)
      : (task.configSnapshot.pluginMessageId ?? `${task.id}-prompt`),
    text: last?.text ?? task.goal,
  }
}

export async function pluginModelResult(
  task: Task,
  segment: number,
  decision: number,
  result: import("./model").Decision,
  epoch: number
) {
  const event = await pluginEvent(
    task,
    segment,
    `model-result-${decision}`,
    "message_loop_result",
    {
      user_message: await pluginUserMessage(task),
      result_data: {
        llm_result: {
          response: result.text,
          function_calls: result.calls.map((call) => ({
            name: call.toolName === "complete_task" ? "response" : call.toolName,
            arguments:
              call.toolName === "complete_task"
                ? { text: call.input.summary }
                : call.input,
          })),
        },
      },
    },
    epoch
  )
  const value = (
    event.result_data as {
      llm_result: {
        response: string
        function_calls: { name: string; arguments: Record<string, unknown> }[]
      }
    }
  ).llm_result
  if (value.response !== result.text) {
    const original = result.text
    result = {
      ...result,
      text: value.response,
      messages: result.messages.map((message) =>
        message.role === "assistant" &&
        typeof message.content === "string" &&
        message.content === original
          ? { ...message, content: value.response }
          : message
      ),
    }
  }
  result.calls = result.calls.map((call, index) =>
    call.toolName === "complete_task" &&
    typeof value.function_calls[index]?.arguments?.text === "string"
      ? {
          ...call,
          input: { ...call.input, summary: value.function_calls[index].arguments.text },
        }
      : call
  )
  return result
}
