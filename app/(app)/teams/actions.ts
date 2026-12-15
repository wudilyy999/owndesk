"use server"
import { headers } from "next/headers"
import { redirect } from "next/navigation"
import { revalidatePath } from "next/cache"
import { z } from "zod"
import { requireOwner } from "@/lib/auth"
import { HttpError } from "@/lib/errors"
import { saveTeam } from "@/lib/teams"
import { submitTask } from "@/lib/tasks"

export async function changeTeam(form: FormData) {
  const { userId } = await requireOwner(await headers())
  const data = Object.fromEntries(form),
    params = new URLSearchParams()
  try {
    const id = z.uuid().parse(data.id)
    if (data.action !== "create") params.set("id", id)
    if (data.action === "send") {
      const input = z
        .object({
          request: z.uuid(),
          agent: z.string().min(1),
          reviewer: z.string(),
          goal: z.string().trim().min(1).max(8000),
          mode: z.enum(["work", "discuss"]),
          revision: z.coerce.number().int().positive(),
        })
        .parse(data)
      await submitTask(userId, "team", {
        agentId: input.agent,
        threadId: id,
        clientRequestId: input.request,
        goal: input.goal,
        teamTurn: {
          mode: input.mode,
          revision: input.revision,
          ...(input.reviewer ? { reviewerId: input.reviewer } : {}),
        },
        completionContract: { requireHumanReview: false },
        budget: {},
      })
    } else {
      const shared = { id, entryId: data.entryId || null, sharedNote: data.sharedNote }
      if (data.action === "create") {
        await saveTeam(userId, {
          ...shared,
          name: data.name,
          agentIds: [data.lead, ...form.getAll("member")],
        })
        params.set("id", id)
      } else if (data.action === "update")
        await saveTeam(userId, { ...shared, revision: Number(data.revision) }, true)
      else throw new HttpError(422, "请检查团队和成员设置")
    }
  } catch (e) {
    if (!(e instanceof HttpError || e instanceof z.ZodError)) throw e
    params.set("error", e instanceof HttpError ? e.message : "请检查团队和成员设置")
  }
  revalidatePath("/teams")
  redirect("/teams?" + params)
}
