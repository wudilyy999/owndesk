"use server"
import { headers } from "next/headers"
import { redirect } from "next/navigation"
import { revalidatePath } from "next/cache"
import { z } from "zod"
import { requireOwner } from "@/lib/auth"
import { HttpError } from "@/lib/errors"
import { updatePage } from "@/lib/project-pages"
import { runRoutineNow } from "@/lib/routines"
import { pool } from "@/db"

export async function changePage(form: FormData) {
  const { userId } = await requireOwner(await headers())
  const data = Object.fromEntries(form)
  const params = new URLSearchParams()
  try {
    if (data.action === "run") {
      const { page, revision, version, requestId } = z
        .object({
          page: z.uuid(),
          revision: z.coerce.number().int().positive(),
          version: z.coerce.number().int().positive(),
          requestId: z.uuid(),
        })
        .parse(data)
      const {
        rows: [bound],
      } = await pool.query(
        "SELECT routine_id FROM project_pages WHERE id=$1 AND owner_id=$2 AND revision=$3",
        [page, userId, revision]
      )
      if (!bound?.routine_id) throw new HttpError(409, "页面已变化，请刷新后重试")
      await runRoutineNow(userId, bound.routine_id, requestId, version)
      params.set("id", page)
      params.set("queued", "1")
    } else {
      const id = await updatePage(userId, data)
      if (id) params.set("id", id)
    }
  } catch (error) {
    if (!(error instanceof HttpError || error instanceof z.ZodError)) throw error
    if (data.action !== "create" && typeof data.page === "string")
      params.set("id", data.page)
    params.set(
      "error",
      error instanceof HttpError ? error.message : "请检查标题、来源和批注"
    )
  }
  revalidatePath("/pages")
  redirect(params.size ? "/pages?" + params : "/pages")
}
