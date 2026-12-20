import { GoogleImport, WatchCondition } from "@/components/library-google"
import { listConnections } from "@/lib/connections"
import Link from "next/link"
import { headers } from "next/headers"
import { notFound, redirect } from "next/navigation"
import { and, eq } from "drizzle-orm"
import { db } from "@/db"
import { libraryEntries, agents, companions } from "@/db/schema"
import { requireOwner } from "@/lib/auth"
import { HttpError } from "@/lib/errors"
import { listEntries, readSource, searchSources, sourceType } from "@/lib/library"
import { PageLayout } from "@/components/page-header"
import { projectFacts } from "@/lib/project-facts"
import { projectEvents } from "@/lib/project-tracking"
import { pool } from "@/db"
import { updateLibrary, projectAction } from "./actions"
import { getT } from "@/lib/i18n/server"
import { Button } from "@/components/ui/button"
import { buttonVariants } from "@/components/ui/button-variants"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { cn } from "@/lib/utils"
const panel = "card space-y-4",
  heading = "text-base font-semibold tracking-tight",
  link = "text-sm text-primary underline-offset-4 hover:underline",
  fileInput =
    "block w-full text-sm text-muted-foreground file:mr-3 file:rounded-lg file:border file:border-border file:bg-surface file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-foreground hover:file:bg-elevated"
const labels = {
  chat: "聊天原话",
  task: "任务",
  artifact: "成果文件",
  upload: "上传附件",
}
const srcUrl = (kind: string, id: string) =>
  `/library?source=${kind}&id=${encodeURIComponent(id)}`
export default async function LibraryPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const t = await getT()
  let owner
  try {
    owner = await requireOwner(await headers())
  } catch (e) {
    if (e instanceof HttpError && e.status === 401) redirect("/login")
    throw e
  }
  const p = await searchParams
  const arg = (k: string) => (typeof p[k] === "string" ? p[k] : "")
  const q = arg("q").trim().slice(0, 180),
    view = arg("view"),
    parsed = sourceType.safeParse(arg("source")),
    filter = sourceType.safeParse(arg("type"))
  const source = parsed.success
    ? await readSource(owner.userId, { kind: parsed.data, id: arg("id") })
    : null
  if (arg("source") && !source) notFound()
  const followup = source && arg("followup") === "1"
  const [entry] = arg("entry")
    ? await db
        .select()
        .from(libraryEntries)
        .where(
          and(
            eq(libraryEntries.ownerId, owner.userId),
            eq(libraryEntries.id, arg("entry"))
          )
        )
    : []
  if (arg("entry") && !entry) notFound()
  const events = entry ? await projectEvents(owner.userId, entry.id) : []
  const deadlinePlan =
    entry?.kind === "followup" && entry.dueDate && !entry.done
      ? (
          await pool.query<{ id: string }>(
            "SELECT id FROM routines WHERE enabled AND deleted_at IS NULL AND event_trigger->>'kind'='followup_due' AND event_trigger->>'entryId'=$1",
            [entry.id]
          )
        ).rows[0]
      : undefined
  const watch = entry
    ? (
        await pool.query(
          "SELECT w.last_error,w.last_checked,w.completion,(w.revision<>a.revision OR NOT a.enabled OR a.tokens_cipher IS NULL) AS stale FROM library_mail_watches w JOIN app_connections a ON a.id=w.connection_id WHERE w.entry_id=$1",
          [entry.id]
        )
      ).rows[0]
    : null
  const targets = source
    ? (
        await pool.query(
          "SELECT id,title FROM library_entries WHERE owner_id=$1 ORDER BY updated_at DESC",
          [owner.userId]
        )
      ).rows
    : []
  const connections = (await listConnections(owner.userId))
    .filter((c) => c.kind === "google" && c.enabled && c.authorized)
    .map((c) => ({ id: String(c.id), name: String(c.name) }))
  const people = await db
    .select({ id: agents.id, name: agents.name })
    .from(companions)
    .innerJoin(agents, eq(agents.id, companions.agentId))
    .where(eq(companions.ownerId, owner.userId))
  const storageAgent = entry
    ? (people[0]?.id ?? (await db.select({ id: agents.id }).from(agents).limit(1))[0]?.id)
    : undefined
  const page = Math.min(10000, Math.max(1, Number.parseInt(arg("page"), 10) || 1)),
    size = 30
  const next = (n: number) =>
    "/library?" +
    new URLSearchParams({ q, view, type: arg("type"), page: String(n) }).toString()
  const [items, hits] = await Promise.all([
    listEntries(
      owner.userId,
      q,
      view === "open" || view === "done" ? "followup" : undefined,
      view === "open" ? false : view === "done" ? true : undefined,
      size + 1,
      (page - 1) * size
    ),
    searchSources(
      owner.userId,
      q,
      filter.success ? filter.data : undefined,
      size + 1,
      (page - 1) * size
    ),
  ])
  return (
    <PageLayout
      title={t("资料库")}
      actions={
        <Link
          className={link}
          href={entry ? "/meetings?id=" + encodeURIComponent(entry.id) : "/meetings"}
        >
          {t("会议准备与跟进")}
        </Link>
      }
      description={t(
        "搜索聊天、任务、文件和笔记，把邮件或文档挂到项目上，跟进还没回复的事。"
      )}
    >
      {arg("error") && (
        <p
          role="alert"
          className="rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"
        >
          {t(arg("error"))}
        </p>
      )}
      <form className={panel} action="/library">
        <label htmlFor="lookup" className={heading}>
          {t("搜索项目记录、聊天、任务、文件名和正文")}
        </label>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Input
            className="sm:flex-1"
            id="lookup"
            name="q"
            maxLength={180}
            defaultValue={q}
            placeholder={t("例如：报价、任务名称、文件名")}
          />
          <select
            aria-label={t("原始资料类型")}
            name="type"
            defaultValue={arg("type")}
            className="sm:w-40"
          >
            <option value="">{t("所有原始资料")}</option>
            {Object.entries(labels).map(([k, v]) => (
              <option key={k} value={k}>
                {t(v)}
              </option>
            ))}
          </select>
          <Button type="submit">{t("搜索")}</Button>
        </div>
      </form>
      {source && (
        <section className={panel}>
          <div className="space-y-1">
            <p className="text-xs text-muted-foreground">
              {t(labels[source.kind])} · {source.at.toISOString().slice(0, 10)}
            </p>
            <h2 className={heading}>{source.title}</h2>
          </div>
          <p className="max-h-80 overflow-y-auto rounded-xl bg-elevated/50 p-4 text-sm leading-6 break-words whitespace-pre-wrap">
            {source.body}
          </p>
          <div className="flex flex-wrap gap-2">
            {source.task && (
              <Link
                className={buttonVariants({ variant: "outline", size: "sm" })}
                href={"/?task=" + encodeURIComponent(source.task)}
              >
                {t("打开任务")}
              </Link>
            )}
            {(source.kind === "artifact" || source.kind === "upload") && (
              <a
                className={buttonVariants({ variant: "outline", size: "sm" })}
                href={
                  "/api/" +
                  (source.kind === "artifact" ? "artifacts" : "uploads") +
                  "/" +
                  encodeURIComponent(source.id)
                }
              >
                {t("下载原文件")}
              </a>
            )}
          </div>
          {targets.length > 0 && (
            <form
              action={projectAction}
              className="flex flex-col gap-2 border-t border-hairline pt-4 sm:flex-row sm:items-end"
            >
              <input type="hidden" name="action" value="attach" />
              <input type="hidden" name="sourceKind" value={source.kind} />
              <input type="hidden" name="sourceId" value={source.id} />
              <label className="flex-1 space-y-1.5 text-sm">
                <span className="block text-muted-foreground">{t("共享给项目")}</span>
                <select name="entry" className="w-full">
                  {targets.map((target) => (
                    <option key={target.id} value={target.id}>
                      {target.title}
                    </option>
                  ))}
                </select>
              </label>
              <Button type="submit" variant="outline">
                {t("加入项目时间线")}
              </Button>
            </form>
          )}
        </section>
      )}
      {q && (
        <section className={panel}>
          <h2 className={heading}>{t("匹配的原始资料")}</h2>
          {!hits.length && (
            <p className="text-sm text-muted-foreground">{t("没有匹配的原始资料。")}</p>
          )}
          <div className="divide-y divide-hairline">
            {hits.slice(0, size).map((h) => (
              <article
                key={h.kind + h.id}
                className="space-y-1 py-3 first:pt-0 last:pb-0"
              >
                <Link
                  className="text-sm font-medium hover:text-primary"
                  href={srcUrl(h.kind, h.id)}
                >
                  <span className="text-muted-foreground">{t(labels[h.kind])} · </span>
                  {h.title}
                </Link>
                <p className="line-clamp-2 text-sm text-muted-foreground">{h.body}</p>
              </article>
            ))}
          </div>
        </section>
      )}
      <section className={panel}>
        <div className="space-y-1">
          <h2 className={heading}>
            {entry
              ? t("编辑条目")
              : source
                ? t("根据这份原文记一条")
                : t("新建项目笔记或待跟进事项")}
          </h2>
          <p className="text-sm text-muted-foreground">
            {t("保存的标题和正文供你的各个助手查询。来源链接只供你查看。")}
          </p>
        </div>
        <form
          key={entry?.id ?? (source ? source.kind + source.id : "new")}
          action={updateLibrary}
          className="space-y-3"
        >
          <input type="hidden" name="action" value="save" />
          {entry && <input type="hidden" name="id" value={entry.id} />}
          {source && (
            <>
              <input type="hidden" name="sourceKind" value={source.kind} />
              <input type="hidden" name="sourceId" value={source.id} />
            </>
          )}
          {entry ? (
            <input type="hidden" name="kind" value={entry.kind} />
          ) : (
            <select
              aria-label={t("条目类型")}
              name="kind"
              defaultValue={followup ? "followup" : "note"}
            >
              <option value="note">{t("共享笔记")}</option>
              <option value="followup">{t("待跟进")}</option>
            </select>
          )}
          <Input
            name="title"
            aria-label={t("标题")}
            defaultValue={
              entry?.title ??
              (source?.kind === "chat" ? source.body : source?.title)?.slice(0, 180)
            }
            maxLength={180}
            placeholder={t("标题")}
          />
          <Textarea
            name="body"
            aria-label={t("正文")}
            defaultValue={entry?.body}
            rows={3}
            maxLength={8000}
            placeholder={t("结论、约定或还在等的事")}
          />
          {!entry && (
            <label className="block space-y-1.5 text-sm">
              <span className="block text-muted-foreground">
                {t("或导入一份 TXT / Markdown / 会议字幕（最多 8000 字）")}
              </span>
              <input
                name="file"
                type="file"
                accept=".md,.txt,.srt,.vtt"
                className={fileInput}
              />
            </label>
          )}
          {entry?.kind !== "note" && (
            <details
              open={entry?.kind === "followup" || !!followup}
              className="panel px-4 py-3 text-sm open:space-y-3"
            >
              <summary className="font-medium">
                {t("待跟进：设置到期日期与聊天提醒")}
              </summary>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="space-y-1.5">
                  <span className="block text-muted-foreground">{t("到期日期")}</span>
                  <Input name="dueDate" type="date" defaultValue={entry?.dueDate ?? ""} />
                </label>
                <label className="space-y-1.5">
                  <span className="block text-muted-foreground">{t("提醒到")}</span>
                  <select
                    name="reminderAgent"
                    defaultValue={entry?.reminderAgent ?? ""}
                    className="w-full"
                  >
                    <option value="">{t("只记在清单")}</option>
                    {people.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </details>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit">{t("保存")}</Button>
            {entry?.kind === "followup" && entry.dueDate && !entry.done && (
              <Link
                className={link}
                href={
                  deadlinePlan
                    ? "/routines#routine-" + encodeURIComponent(deadlinePlan.id)
                    : "/routines?followup=" + encodeURIComponent(entry.id)
                }
              >
                {deadlinePlan ? t("查看自动跟进计划") : t("设置到期自动跟进")}
              </Link>
            )}
            {entry?.sourceKind && entry.sourceId && (
              <Link className={link} href={srcUrl(entry.sourceKind, entry.sourceId)}>
                {t("查看原始出处")}
              </Link>
            )}
          </div>
        </form>
        {entry && (
          <form action={updateLibrary} className="border-t border-hairline pt-3">
            <input type="hidden" name="id" value={entry.id} />
            <Button
              type="submit"
              variant="destructive"
              size="sm"
              name="action"
              value="delete"
            >
              {t("删除此条目")}
            </Button>
          </form>
        )}
      </section>
      {entry && storageAgent && (
        <form
          className={panel}
          action={"/api/uploads?agentId=" + encodeURIComponent(storageAgent)}
          method="post"
          encType="multipart/form-data"
        >
          <input type="hidden" name="project" value={entry.id} />
          <label className="block space-y-1.5">
            <span className={cn(heading, "block")}>{t("添加项目文件")}</span>
            <span className="block text-sm text-muted-foreground">
              {t("支持文字 PDF、Word、Excel 和 CSV，单份最多 20 MB。")}
            </span>
            <input
              required
              name="file"
              type="file"
              accept=".pdf,.docx,.xlsx,.csv"
              className={cn(fileInput, "pt-1")}
            />
          </label>
          <Button type="submit" variant="outline">
            {t("上传并共享正文")}
          </Button>
        </form>
      )}
      {entry && (events.length > 0 || watch) && (
        <section className={panel}>
          <h2 className={heading}>{t("项目时间线")}</h2>
          {projectFacts(events).length > 0 && (
            <dl className="grid gap-2 rounded-xl bg-elevated/50 p-4 text-sm">
              {projectFacts(events).map((f) => (
                <div key={f.field} className="flex flex-wrap gap-x-2">
                  <dt className="font-medium">{f.field}</dt>
                  <dd className="text-muted-foreground">
                    {f.value}{" "}
                    <a className={link} href={f.origin}>
                      {t("原文")}
                    </a>
                  </dd>
                </div>
              ))}
            </dl>
          )}
          {watch && !entry.done && (
            <form action={projectAction} className="flex flex-wrap items-center gap-3">
              <input type="hidden" name="entry" value={entry.id} />
              <WatchCondition key={watch.completion} value={watch.completion} />
              <Button
                type="submit"
                size="sm"
                variant="outline"
                name="action"
                value="condition"
              >
                {t("更新完成条件")}
              </Button>
            </form>
          )}
          {watch && (
            <form
              action={projectAction}
              className="flex flex-wrap items-center justify-between gap-3"
            >
              <input type="hidden" name="entry" value={entry.id} />
              <p role="status" className="text-sm text-muted-foreground">
                {(watch.stale && t("连接已变化，请重新核对账号")) ||
                  (watch.last_error && t(watch.last_error)) ||
                  (watch.last_checked ? t("正在跟踪邮件回复") : t("等待首次检查"))}
              </p>
              {(watch.stale || watch.last_error) && (
                <>
                  <Link href="/settings?section=apps#connections" className={link}>
                    {t("检查 Google 连接")}
                  </Link>
                  <Button type="submit" name="action" value="resume" size="sm">
                    {t("核对并恢复跟进")}
                  </Button>
                </>
              )}
              <Button
                type="submit"
                variant="outline"
                size="sm"
                name="action"
                value="stop"
              >
                {t("停止同步此会话")}
              </Button>
            </form>
          )}
          <div className="divide-y divide-hairline">
            {events.map((e) => (
              <details key={e.origin} className="py-2.5 text-sm">
                <summary>
                  <span className="text-muted-foreground">
                    {e.at.toISOString().slice(0, 10)}
                  </span>{" "}
                  · {e.title}
                </summary>
                <p className="mt-2 whitespace-pre-wrap text-muted-foreground">{e.body}</p>
                <a className={link} href={e.origin}>
                  {t("查看原文")}
                </a>
              </details>
            ))}
          </div>
        </section>
      )}
      <GoogleImport connections={connections} people={people} />
      <section className={panel}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className={heading}>{t("我的条目")}</h2>
          <nav className="flex gap-1 rounded-xl border border-edge bg-elevated/70 p-1 text-sm shadow-recess">
            {[
              ["all", t("全部")],
              ["open", t("待跟进")],
              ["done", t("已完成")],
            ].map(([k, v]) => (
              <Link
                key={k}
                aria-current={(view || "all") === k ? "page" : undefined}
                className="rounded-md px-3 py-1 text-muted-foreground transition-colors hover:text-foreground aria-[current=page]:bg-surface aria-[current=page]:font-medium aria-[current=page]:text-foreground aria-[current=page]:shadow-tile aria-[current=page]:ring-1 aria-[current=page]:ring-edge"
                href={"/library?view=" + k + "&q=" + encodeURIComponent(q)}
              >
                {v}
              </Link>
            ))}
          </nav>
        </div>
        {!items.length && (
          <p className="text-sm text-muted-foreground">{t("这里暂时没有条目。")}</p>
        )}
        <div className="divide-y divide-hairline">
          {items.slice(0, size).map((r) => (
            <article key={r.id} className="space-y-1 py-3 first:pt-0 last:pb-0">
              <div className="flex flex-wrap items-baseline gap-x-2">
                <Link
                  className="font-medium hover:text-primary"
                  href={"/library?entry=" + encodeURIComponent(r.id)}
                >
                  {r.title}
                </Link>
                {r.dueDate && (
                  <span className="text-xs text-muted-foreground">{r.dueDate}</span>
                )}
              </div>
              <p className="line-clamp-2 text-sm whitespace-pre-wrap text-muted-foreground">
                {r.body}
              </p>
              <form action={updateLibrary} className="flex flex-wrap gap-3 text-sm">
                <input type="hidden" name="id" value={r.id} />
                {r.kind === "followup" && (
                  <button
                    className={link}
                    name="action"
                    value={r.done ? "reopen" : "complete"}
                  >
                    {r.done ? t("重新跟进") : t("标记已完成")}
                  </button>
                )}
                {r.sourceKind && r.sourceId && (
                  <Link className={link} href={srcUrl(r.sourceKind, r.sourceId)}>
                    {t("原始出处")}
                  </Link>
                )}
              </form>
            </article>
          ))}
        </div>
      </section>
      {(page > 1 || items.length > size || hits.length > size) && (
        <nav className="flex justify-between gap-3">
          {page > 1 ? (
            <Link
              className={buttonVariants({ variant: "outline", size: "sm" })}
              href={next(page - 1)}
            >
              {t("上一页")}
            </Link>
          ) : (
            <span />
          )}
          {(items.length > size || hits.length > size) && (
            <Link
              className={buttonVariants({ variant: "outline", size: "sm" })}
              href={next(page + 1)}
            >
              {t("下一页")}
            </Link>
          )}
        </nav>
      )}
    </PageLayout>
  )
}
