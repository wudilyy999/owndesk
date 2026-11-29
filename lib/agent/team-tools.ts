import { tool } from "ai"
import { z } from "zod"
export const childHandle = z.object({ id: z.string().uuid() })
export const childControls = {
  wait_agent: tool({
    description: "Collect this child’s report and sources. Waits only for this child.",
    inputSchema: childHandle,
  }),
  list_subagents: tool({
    description: "List children in the current assignment and their status.",
    inputSchema: z.object({}),
  }),
  close_agent: tool({
    description: "Cancel an outstanding child. Already incurred usage remains recorded.",
    inputSchema: childHandle,
  }),
}
export const analysisAssignment = z.object({
  brief: z.string().trim().min(1).max(1800),
  receipts: z.array(z.string().min(1).max(180)).max(4).default([]),
})
export const taskTeamTools = {
  spawn_agent: tool({
    description:
      "Dispatch an independent read-only analyst. Give a self-contained brief and optionally IDs of captured text receipts from this segment. The child sees just this input, has no workstation, and cannot make changes. Continue other work and collect its report with wait_agent.",
    inputSchema: analysisAssignment,
  }),
  ...childControls,
}
export const childCommand = z.discriminatedUnion("action", [
  z.object({ action: z.literal("cancel"), id: z.uuid(), requestId: z.uuid() }),
  z.object({ action: z.literal("select"), id: z.uuid(), requestId: z.uuid() }),
  z.object({
    action: z.enum(["guide", "fork"]),
    id: z.uuid(),
    requestId: z.uuid(),
    text: z.string().trim().min(1).max(1800),
  }),
])
