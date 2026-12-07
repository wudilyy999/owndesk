import { z } from "zod"
import { requireOwner, requireSameOrigin } from "@/lib/auth"
import { errorResponse } from "@/lib/errors"
import { manualHistory, rollbackManual } from "@/lib/evolution/manual-evolution"
import { workerRequest } from "@/lib/worker-request"

export async function GET(request: Request) {
  try {
    const owner = await requireOwner(request.headers)
    const id = z.uuid().parse(new URL(request.url).searchParams.get("id"))
    return Response.json(await manualHistory(owner.userId, id), {
      headers: { "Cache-Control": "private, no-store" },
    })
  } catch (error) {
    return errorResponse(error)
  }
}
export async function POST(request: Request) {
  try {
    requireSameOrigin(request)
    const owner = await requireOwner(request.headers)
    const input = z
      .discriminatedUnion("action", [
        z.object({
          action: z.literal("revise"),
          id: z.uuid(),
          agentId: z.uuid(),
          request: z.string().trim().min(1).max(2000),
          requestId: z.uuid(),
          autoAdopt: z.boolean().default(false),
        }),
        z.object({
          action: z.literal("rollback"),
          id: z.uuid(),
          revision: z.number().int().positive(),
          expectedRevision: z.number().int().positive(),
        }),
      ])
      .parse(await request.json())
    return Response.json(
      input.action === "rollback"
        ? await rollbackManual(
            owner.userId,
            input.id,
            input.revision,
            input.expectedRevision
          )
        : await workerRequest(
            request,
            "/internal/improvements",
            { ...input, action: "manual" },
            30000
          )
    )
  } catch (error) {
    return errorResponse(error)
  }
}
