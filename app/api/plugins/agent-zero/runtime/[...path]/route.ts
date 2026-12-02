import { requireOwner } from "@/lib/auth"
import { pluginRuntimeAsset } from "@/lib/agent-zero-ui"
import { errorResponse } from "@/lib/errors"
export const runtime = "nodejs"
export async function GET(
  request: Request,
  context: { params: Promise<{ path: string[] }> }
) {
  try {
    await requireOwner(request.headers)
    const asset = await pluginRuntimeAsset((await context.params).path)
    return new Response(new Uint8Array(asset.bytes), {
      headers: { "Content-Type": asset.type, "Cache-Control": "private, no-store" },
    })
  } catch (error) {
    return errorResponse(error)
  }
}
