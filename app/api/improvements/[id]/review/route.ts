import { requireOwner, requireSameOrigin } from "@/lib/auth"
import { errorResponse } from "@/lib/errors"
import { workerRequest } from "@/lib/worker-request"
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    requireSameOrigin(req)
    await requireOwner(req.headers)
    return Response.json(
      await workerRequest(req, "/internal/source-review", {
        ...(await req.json()),
        objectiveId: (await ctx.params).id,
      })
    )
  } catch (e) {
    return errorResponse(e)
  }
}
