import { z } from "zod"
import { requireOwner, requireSameOrigin } from "@/lib/auth"
import { errorResponse } from "@/lib/errors"
import { workerRequest } from "@/lib/worker-request"

export async function POST(request: Request) {
  try {
    requireSameOrigin(request)
    await requireOwner(request.headers)
    const body = z
      .object({ id: z.string().min(1).max(100), action: z.enum(["start", "dismiss"]) })
      .parse(await request.json())
    return Response.json(
      await workerRequest(request, "/internal/improvements", {
        action: "issue",
        issueId: body.id,
        decision: body.action,
      })
    )
  } catch (error) {
    return errorResponse(error)
  }
}
