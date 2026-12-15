import { requireOwner } from "@/lib/auth"
import { errorResponse } from "@/lib/errors"
import { calendarFile } from "@/lib/meetings"
export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const owner = await requireOwner(request.headers)
    const text = await calendarFile(owner.userId, (await context.params).id)
    return new Response(text, {
      headers: {
        "Content-Type": "text/calendar; charset=utf-8",
        "Cache-Control": "private, no-store",
        "Content-Disposition": 'attachment; filename="followup.ics"',
      },
    })
  } catch (e) {
    return errorResponse(e)
  }
}
