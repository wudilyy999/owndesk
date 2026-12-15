"use server"
import { headers } from "next/headers"
import { redirect } from "next/navigation"
import { revalidatePath } from "next/cache"
import { z } from "zod"
import { requireOwner } from "@/lib/auth"
import { HttpError } from "@/lib/errors"
import { addAction, syncMeetingCalendar } from "@/lib/meetings"
export async function updateMeeting(form: FormData) {
  const { userId } = await requireOwner(await headers())
  const data = Object.fromEntries(form),
    params = new URLSearchParams()
  try {
    const id = z.string().min(1).max(100).parse(data.meetingId)
    params.set("id", id)
    if (data.action === "calendar") {
      const bound = z
        .object({
          item: z.string().regex(/^[0-9a-f]{40}$/),
          connection: z.string().min(1),
          revision: z.coerce.number().int().positive(),
        })
        .parse(data)
      params.set(
        "status",
        await syncMeetingCalendar(userId, bound.item, bound.connection, bound.revision)
      )
    } else {
      await addAction(userId, data)
      params.set("status", "followup")
    }
  } catch (e) {
    if (!(e instanceof HttpError || e instanceof z.ZodError)) throw e
    params.set(
      "error",
      e instanceof HttpError ? e.message : "请检查行动项、责任人、日期和会议依据"
    )
  }
  revalidatePath("/meetings")
  revalidatePath("/activity")
  revalidatePath("/library")
  redirect("/meetings?" + params + "#followups")
}
