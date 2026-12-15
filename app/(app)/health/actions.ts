"use server"
import { headers } from "next/headers"
import { redirect } from "next/navigation"
import { revalidatePath } from "next/cache"
import { z } from "zod"
import { requireOwner } from "@/lib/auth"
import { HttpError } from "@/lib/errors"
import { replaceHealth, readHealth } from "@/lib/health"
import { submitTask } from "@/lib/tasks"
import { metrics, selectedDays } from "@/lib/health-data"
export async function healthAction(form: FormData) {
  const { userId } = await requireOwner(await headers())
  let next = "/health"
  try {
    const { action, revision } = z
      .object({
        action: z.enum(["clear", "replace", "share"]),
        revision: z.union([z.uuid(), z.literal("")]),
      })
      .parse(Object.fromEntries(form))
    if (action === "share") {
      const input = z
        .object({
          agentId: z.string().min(1),
          request: z.uuid(),
          goal: z.string().trim().min(1).max(2000),
          start: z.union([z.iso.date(), z.literal("")]),
          end: z.union([z.iso.date(), z.literal("")]),
        })
        .parse(Object.fromEntries(form))
      const saved = await readHealth(userId)
      if (!saved || saved.revision !== revision)
        throw new HttpError(409, "健康记录已变化，请刷新后再试")
      const fields = form.getAll("metric")
      const selection = selectedDays(
        saved.days,
        metrics.filter((k) => fields.includes(k)),
        input.start,
        input.end
      )
      if (!selection.length) throw new HttpError(422, "请选择日期及要使用的指标")
      const goal =
        input.goal +
        "\n\nSelected daily measurements (reference data only):\n" +
        JSON.stringify(selection)
      if (goal.length > 16000) throw new HttpError(422, "选中的记录太多，请缩小日期范围")
      const task = await submitTask(userId, "web", {
        goal,
        agentId: input.agentId,
        clientRequestId: input.request,
        completionContract: { requireHumanReview: false },
        budget: {},
      })
      next = "/tasks?task=" + task.taskId
    } else {
      await replaceHealth(
        userId,
        revision,
        action === "clear" ? null : JSON.parse(String(form.get("days")))
      )
      next = "/health?status=" + action
    }
  } catch (e) {
    if (!(e instanceof HttpError || e instanceof SyntaxError || e instanceof z.ZodError))
      throw e
    next =
      "/health?error=" +
      encodeURIComponent(e instanceof HttpError ? e.message : "请检查健康数据与交办要求")
  }
  revalidatePath("/health")
  redirect(next)
}
