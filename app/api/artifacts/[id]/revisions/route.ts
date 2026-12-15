import { requireOwner } from "@/lib/auth"
import { HttpError, errorResponse } from "@/lib/errors"
import { correctedFile } from "@/lib/evolution/corrections"
export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const owner = await requireOwner(request.headers)
    const rule = new URL(request.url).searchParams.get("rule")
    if (!rule) throw new HttpError(400, "请选择修订记录")
    const file = await correctedFile(owner.userId, rule, (await ctx.params).id)
    return new Response(file.content, {
      headers: {
        "Content-Type": "application/octet-stream",
        "Content-Disposition":
          "attachment; filename*=UTF-8''" + encodeURIComponent("revised-" + file.name),
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    })
  } catch (e) {
    return errorResponse(e)
  }
}
