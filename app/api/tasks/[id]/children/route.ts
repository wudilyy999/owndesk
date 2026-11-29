import { requireOwner, requireSameOrigin } from "@/lib/auth"
import { errorResponse } from "@/lib/errors"
import { workerRequest } from "@/lib/worker-request"
import { childCommand } from "@/lib/agent/team-tools"
export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    requireSameOrigin(request)
    await requireOwner(request.headers)
    const { id } = await ctx.params
    return Response.json(
      await workerRequest(request, "/internal/child-control", {
        taskId: id,
        ...childCommand.parse(await request.json()),
      })
    )
  } catch (e) {
    return errorResponse(e)
  }
}
