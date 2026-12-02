import { requireOwner, requireSameOrigin } from "@/lib/auth"
import { pluginOperationRequestSchema } from "@/lib/agent-zero-operations"
import { workerRequest } from "@/lib/worker-request"
import { errorResponse, HttpError } from "@/lib/errors"
export const runtime = "nodejs"
export async function POST(request: Request) {
  try {
    requireSameOrigin(request)
    await requireOwner(request.headers)
    const raw = await request.text()
    if (Buffer.byteLength(raw) > 60000)
      throw new HttpError(413, "Plugin operation input too large")
    const body = pluginOperationRequestSchema.parse(JSON.parse(raw))
    if (body.operation.kind === "host")
      throw new HttpError(400, "Background host requests are internal")
    return Response.json(
      await workerRequest(request, "/internal/plugin-operation", body, 620000),
      { headers: { "Cache-Control": "private, no-store" } }
    )
  } catch (error) {
    return errorResponse(error)
  }
}
