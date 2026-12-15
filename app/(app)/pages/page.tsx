import { quoteKey } from "@/lib/project-facts"
import { randomUUID } from "node:crypto"
import { headers } from "next/headers"
import { notFound, redirect } from "next/navigation"
import Link from "next/link"
import { and, desc, eq, isNull } from "drizzle-orm"
import { db } from "@/db"
import { projectPages, libraryEntries, routines } from "@/db/schema"
import { requireOwner } from "@/lib/auth"
import { HttpError } from "@/lib/errors"
import { pageRows } from "@/lib/project-pages"
import { getT, getLocale } from "@/lib/i18n/server"
import { PageLayout, EmptyState } from "@/components/page-header"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { changePage } from "./actions"
import { RefreshPage } from "./refresh"

export default async function Pages({
  searchParams,
}: {
  searchParams: Promise<{ id?: string; error?: string; queued?: string }>
}) {
  const owner = await requireOwner(await headers()).catch((e) => {
    if (e instanceof HttpError && e.status === 401) redirect("/login")
    throw e
  })
  const { id, error, queued } = await searchParams
  const t = await getT()
  const problem = error && (
    <p role="alert" className="text-sm text-destructive">
      {t(error)}
    </p>
  )
  if (!id) {
    const pages = await db
      .select()
      .from(projectPages)
      .where(eq(projectPages.ownerId, owner.userId))
      .orderBy(desc(projectPages.updatedAt))
    return (
      <PageLayout
        title={t("跟踪页")}
        description={t("把分散的项目放在一起。数据跟着来源更新，批注留在这里。")}
      >
        {problem}
        <form action={changePage} className="card flex flex-wrap items-center gap-3">
          <input type="hidden" name="page" value={randomUUID()} />
          <Input
            className="min-w-0 flex-1 basis-52"
            name="title"
            required
            maxLength={120}
            placeholder={t("例如：本月供应商报价")}
            aria-label={t("页面标题")}
          />
          <Button type="submit" name="action" value="create">
            {t("新建跟踪页")}
          </Button>
        </form>
        <div className="grid gap-4 sm:grid-cols-2">
          {pages.map((p) => (
            <Link
              key={p.id}
              href={"/pages?id=" + p.id}
              className="card font-medium [overflow-wrap:anywhere] hover:text-primary"
            >
              {p.title}
            </Link>
          ))}
        </div>
      </PageLayout>
    )
  }
  if (typeof id !== "string") notFound()
  const [page] = await db
    .select()
    .from(projectPages)
    .where(and(eq(projectPages.ownerId, owner.userId), eq(projectPages.id, id)))
  if (!page) notFound()
  const [locale, rows, options, plans] = await Promise.all([
    getLocale(),
    pageRows(owner.userId, page.id),
    db
      .select({ id: libraryEntries.id, title: libraryEntries.title })
      .from(libraryEntries)
      .where(eq(libraryEntries.ownerId, owner.userId))
      .orderBy(desc(libraryEntries.updatedAt)),
    db
      .select({ id: routines.id, name: routines.name, version: routines.planVersion })
      .from(routines)
      .where(isNull(routines.deletedAt))
      .orderBy(routines.name),
  ])
  const plan = plans.find((r) => r.id === page.routineId)
  const shown = new Set(rows.map((r) => r.id))
  const available = options.filter((e) => !shown.has(e.id))
  const fields = (
    <>
      <input type="hidden" name="page" value={id} />
      <input type="hidden" name="revision" value={page.revision} />
    </>
  )
  const date = new Intl.DateTimeFormat(locale, {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: owner.timeZone,
  })
  const link = "text-sm text-primary hover:underline"
  return (
    <PageLayout
      title={page.title}
      description={t("每分钟从资料库刷新，展开编辑时暂停。")}
      actions={
        <Link href="/pages" className={link}>
          {t("全部跟踪页")}
        </Link>
      }
    >
      <RefreshPage />
      {problem}
      {queued && (
        <Link role="status" href={"/routines#routine-" + plan?.id} className={link}>
          {t("运行已受理，查看计划与历史")}
        </Link>
      )}
      <div className="card space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {available.length ? (
            <form action={changePage} className="flex min-w-0 flex-1 flex-wrap gap-2">
              {fields}
              <select
                name="entry"
                aria-label={t("选择资料")}
                required
                className="max-w-full min-w-0 flex-1 basis-40"
              >
                {available.map((e) => (
                  <option value={e.id} key={e.id}>
                    {e.title}
                  </option>
                ))}
              </select>
              <Button type="submit" name="action" value="add" variant="outline">
                {t("添加到页面")}
              </Button>
            </form>
          ) : (
            <Link href="/library" className={link}>
              {t("去资料库添加来源")}
            </Link>
          )}
          {plan && (
            <form action={changePage}>
              {fields}
              <input type="hidden" name="version" value={plan.version} />
              <input type="hidden" name="requestId" value={randomUUID()} />
              <Button type="submit" name="action" value="run">
                {t("立即运行 {0}", plan.name)}
              </Button>
            </form>
          )}
        </div>
        <details>
          <summary className="cursor-pointer text-sm text-muted-foreground">
            {t("标题与操作按钮")}
          </summary>
          <form
            action={changePage}
            key={page.revision}
            className="mt-3 grid gap-3 text-sm"
          >
            {fields}
            <label>
              {t("页面标题")}
              <Input name="title" required maxLength={120} defaultValue={page.title} />
            </label>
            <label>
              {t("绑定已保存的例程")}
              <select
                className="block w-full"
                name="routine"
                defaultValue={plan?.id ?? ""}
              >
                <option value="">{t("不显示操作按钮")}</option>
                {plans.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
            <span className="text-xs text-muted-foreground">
              {t("运行按钮按例程原有指令执行。页面批注仅供你查看。")}
            </span>
            <Button type="submit" name="action" value="edit">
              {t("保存页面设置")}
            </Button>
          </form>
          <details className="mt-4 text-sm">
            <summary>{t("删除跟踪页")}</summary>
            <form className="mt-3" action={changePage}>
              {fields}
              <p>{t("删除页面和批注，保留资料库原件和例程。")}</p>
              <Button type="submit" variant="outline" name="action" value="delete">
                {t("确认删除页面")}
              </Button>
            </form>
          </details>
        </details>
      </div>
      {!rows.length && (
        <EmptyState title={t("从上方添加第一条资料")}>
          {t("选择一个正在跟进的邮件项目，就能在这里看报价变化和来源。")}
        </EmptyState>
      )}
      <div className="grid items-start gap-4 sm:grid-cols-2">
        {rows.map((r) => {
          const latest = r.prices[0]
          const prior = r.prices.find(
            (e) => quoteKey(e.amount) !== quoteKey(latest.amount)
          )
          return (
            <article
              key={r.id}
              className="card min-w-0 space-y-3 [overflow-wrap:anywhere]"
            >
              <div className="flex items-start justify-between gap-3">
                <h2 className="font-semibold">{r.label || r.title}</h2>
                {r.kind === "followup" && (
                  <span className="shrink-0 rounded-full bg-elevated px-2.5 py-1 text-xs">
                    {r.done ? t("已完成") : t("待跟进")}
                  </span>
                )}
              </div>
              {latest && (
                <div className="space-y-1">
                  <a
                    className="text-2xl font-semibold tracking-tight text-primary tabular-nums hover:underline"
                    href={latest.origin}
                  >
                    {latest.amount}
                  </a>
                  {prior && (
                    <p className="text-sm text-muted-foreground">
                      {t("上次报价：")}
                      <a className="underline" href={prior.origin}>
                        {prior.amount}
                      </a>
                    </p>
                  )}
                </div>
              )}
              <p className="line-clamp-4 text-sm whitespace-pre-wrap text-muted-foreground">
                {r.body}
              </p>
              {r.note && (
                <p className="rounded-xl bg-elevated p-3 text-sm whitespace-pre-wrap">
                  {r.note}
                </p>
              )}
              <div className="flex flex-wrap justify-between gap-2 text-sm">
                <Link href={"/library?entry=" + r.id} className={link}>
                  {t("打开原项目")}
                </Link>
                {r.due_date && <span>{r.due_date}</span>}
              </div>
              {r.updates.length > 0 && (
                <details>
                  <summary className="cursor-pointer text-sm">{t("近期来源")}</summary>
                  <ul className="mt-2 space-y-2">
                    {r.updates.map((e) => (
                      <li className="text-xs" key={e.origin}>
                        <a href={e.origin} className="hover:underline">
                          {date.format(new Date(e.at))} · {e.amount || e.title}
                        </a>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
              <details>
                <summary className="cursor-pointer text-sm text-muted-foreground">
                  {t("编辑标题与批注")}
                </summary>
                <form
                  key={page.revision}
                  className="mt-3 grid gap-2 text-sm"
                  action={changePage}
                >
                  {fields}
                  <input type="hidden" name="entry" value={r.id} />
                  <label>
                    {t("显示名称")}
                    <Input
                      name="label"
                      placeholder={r.title}
                      maxLength={100}
                      defaultValue={r.label}
                    />
                  </label>
                  <label>
                    {t("页面批注")}
                    <Textarea name="note" defaultValue={r.note} maxLength={2000} />
                  </label>
                  <div className="flex flex-wrap gap-2">
                    <Button type="submit" name="action" value="annotate">
                      {t("保存批注")}
                    </Button>
                    <Button type="submit" variant="outline" name="action" value="remove">
                      {t("从页面移除")}
                    </Button>
                  </div>
                </form>
              </details>
            </article>
          )
        })}
      </div>
    </PageLayout>
  )
}
