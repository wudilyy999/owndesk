import { requireOwner } from "@/lib/auth"
import { pluginAsset } from "@/lib/agent-zero-ui"
import { errorResponse } from "@/lib/errors"
export const runtime = "nodejs"
export async function GET(
  request: Request,
  context: { params: Promise<{ plugin: string; path: string[] }> }
) {
  try {
    await requireOwner(request.headers)
    const params = await context.params
    const asset = await pluginAsset(params.plugin, params.path, new URL(request.url))
    return new Response(new Uint8Array(asset.bytes), {
      headers: {
        "Content-Type": asset.type,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    })
  } catch (error) {
    return errorResponse(error)
  }
}
