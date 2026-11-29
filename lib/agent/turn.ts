import { ToolLoopAgent, isStepCount, type ToolLoopAgentSettings, type ToolSet } from "ai"
import { z } from "zod"
// Same inference loop for a streamed conversation and a durable decision. The worker
// commits tool intents itself; it must never hand its effect callbacks to the SDK.
export function agentTurn<T extends ToolSet>(options: ToolLoopAgentSettings<never, T>) {
  return new ToolLoopAgent<never, T>({
    stopWhen: isStepCount(1),
    maxRetries: 0,
    ...options,
  })
}
export function toolSchemas(tools: ToolSet) {
  return Object.entries(tools).map(([name, t]) => ({
    name,
    description: t.description,
    schema: z.toJSONSchema(t.inputSchema as z.ZodType),
  }))
}
