import { z } from "zod"
import { and, eq, isNull, sql } from "drizzle-orm"
import { db, pool } from "@/db"
import { projectPages, projectPageRows, libraryEntries, routines } from "@/db/schema"
import { HttpError } from "./errors"

export const pageRoutine = and(
  isNull(routines.deletedAt),
  sql`${routines.eventTrigger}->>'kind' IS DISTINCT FROM 'followup_due'`
)

const id = z.string().min(1).max(100)
const title = z.string().trim().min(1).max(120)
const revision = z.coerce.number().int().positive()
const changes = z.discriminatedUnion("action", [
  z.object({ action: z.literal("create"), page: z.uuid(), title }),
  z.object({
    action: z.literal("edit"),
    page: id,
    revision,
    title,
    routine: id.or(z.literal("")),
  }),
  z.object({ action: z.literal("add"), page: id, revision, entry: id }),
  z.object({
    action: z.literal("annotate"),
    page: id,
    revision,
    entry: id,
    label: z.string().trim().max(100),
    note: z.string().trim().max(2000),
  }),
  z.object({ action: z.literal("remove"), page: id, revision, entry: id }),
  z.object({ action: z.literal("delete"), page: id, revision }),
])

export async function updatePage(owner: string, input: unknown) {
  const data = changes.parse(input)
  return db.transaction(async (tx) => {
    if (data.action === "create") {
      const [created] = await tx
        .insert(projectPages)
        .values({ ownerId: owner, id: data.page, title: data.title })
        .onConflictDoNothing()
        .returning()
      if (!created) {
        const [existing] = await tx
          .select()
          .from(projectPages)
          .where(
            and(
              eq(projectPages.ownerId, owner),
              eq(projectPages.id, data.page),
              eq(projectPages.title, data.title)
            )
          )
        if (!existing) throw new HttpError(409, "页面已变化，请刷新后重试")
      }
      return data.page
    }
    const scope = and(
      eq(projectPages.id, data.page),
      eq(projectPages.ownerId, owner),
      eq(projectPages.revision, data.revision)
    )
    const [page] = await tx
      .update(projectPages)
      .set({ revision: sql`revision+1`, updatedAt: new Date() })
      .where(scope)
      .returning()
    if (!page) throw new HttpError(409, "页面已变化，请刷新后重试")
    if (data.action === "delete") {
      await tx.delete(projectPages).where(eq(projectPages.id, data.page))
      return null
    }
    if (data.action === "edit") {
      if (data.routine) {
        const [routine] = await tx
          .select({ id: routines.id })
          .from(routines)
          .where(and(eq(routines.id, data.routine), pageRoutine))
        if (!routine) throw new HttpError(409, "此计划不可手动运行，请重新选择")
      }
      await tx
        .update(projectPages)
        .set({ title: data.title, routineId: data.routine || null })
        .where(eq(projectPages.id, data.page))
    } else if (data.action === "add") {
      const [entry] = await tx
        .select({ id: libraryEntries.id })
        .from(libraryEntries)
        .where(and(eq(libraryEntries.id, data.entry), eq(libraryEntries.ownerId, owner)))
        .for("key share")
      if (!entry) throw new HttpError(404, "来源已不可用")
      await tx
        .insert(projectPageRows)
        .values({ pageId: data.page, entryId: data.entry })
        .onConflictDoNothing()
    } else {
      const row = and(
        eq(projectPageRows.pageId, data.page),
        eq(projectPageRows.entryId, data.entry)
      )
      const updated =
        data.action === "remove"
          ? await tx.delete(projectPageRows).where(row)
          : await tx
              .update(projectPageRows)
              .set({ label: data.label, note: data.note })
              .where(row)
      if (!updated.rowCount) throw new HttpError(409, "来源已不可用")
    }
    return data.page
  })
}

export async function pageRows(owner: string, page: string) {
  return (
    await pool.query<{
      id: string
      title: string
      label: string
      note: string
      kind: string
      done: boolean
      body: string
      due_date: string | null
      prices: { origin: string; amount: string }[]
      updates: { origin: string; at: string; title: string; amount: string | null }[]
    }>(
      `SELECT l.id,l.title,l.kind,l.done,left(l.body,320) body,l.due_date::text,r.label,r.note,
  ARRAY(SELECT jsonb_build_object('origin',e.origin,'amount',e.quote_amount)
    FROM library_project_events e WHERE e.entry_id=l.id AND e.quote_amount IS NOT NULL ORDER BY e.at DESC,e.origin DESC) AS prices,
  ARRAY(SELECT jsonb_build_object('origin',e.origin,'at',e.at,'title',e.title,'amount',e.quote_amount)
    FROM library_project_events e WHERE e.entry_id=l.id ORDER BY e.at DESC,e.origin DESC LIMIT 12) AS updates
 FROM project_pages p JOIN project_page_rows r ON p.id=r.page_id
 JOIN library_entries l ON l.id=r.entry_id AND l.owner_id=p.owner_id
 WHERE p.id=$1 AND p.owner_id=$2 ORDER BY r.added_at,l.id`,
      [page, owner]
    )
  ).rows
}
