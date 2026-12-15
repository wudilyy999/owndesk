import { randomUUID } from "node:crypto"
import { headers } from "next/headers"
import { redirect, notFound } from "next/navigation"
import Link from "next/link"
import { eq, desc } from "drizzle-orm"
import { db } from "@/db"
import { libraryEntries } from "@/db/schema"
import { getT } from "@/lib/i18n/server"
import { listAgents } from "@/lib/agents"
import { requireOwner } from "@/lib/auth"
import { HttpError } from "@/lib/errors"
import { teams, teamHistory } from "@/lib/teams"
import { PageLayout } from "@/components/page-header"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Button } from "@/components/ui/button"
import { changeTeam } from "./actions"
import { TeamComposer } from "./composer"

const link = "text-sm font-medium text-primary hover:underline"
const stageLabels = { answer: "成员答复", review: "独立复核", summary: "主助手汇总" }
export default async function TeamsPage({
  searchParams,
}: {
  searchParams: Promise<{ id?: string; error?: string }>
}) {
  const owner = await requireOwner(await headers()).catch((e) => {
    if (e instanceof HttpError && e.status === 401) redirect("/login")
    throw e
  })
  const { id, error } = await searchParams
  if (id !== undefined && (typeof id !== "string" || !id)) notFound()
  const [groups, t, entries] = await Promise.all([
    teams(owner.userId, id),
    getT(),
    db
      .select({ id: libraryEntries.id, title: libraryEntries.title })
      .from(libraryEntries)
      .where(eq(libraryEntries.ownerId, owner.userId))
      .orderBy(desc(libraryEntries.updatedAt)),
  ])
  const group = id ? groups[0] : undefined
  const alert = typeof error === "string" && (
    <p role="alert" className="text-sm text-destructive">
      {t(error)}
    </p>
  )
  const shared = (
    <>
      <label className="grid gap-1">
        {t("共享笔记")}
        <Textarea
          maxLength={4000}
          name="sharedNote"
          defaultValue={group?.sharedNote}
          placeholder={t("例如：比较报价时包含运费，按到货日排序。")}
        />
      </label>
      <label className="grid gap-1">
        {t("共享一条资料")}
        <select
          aria-label={t("共享一条资料")}
          name="entryId"
          defaultValue={group?.entryId ?? ""}
        >
          <option value="">{t("只用群内资料")}</option>
          {entries.map((e) => (
            <option key={e.id} value={e.id}>
              {e.title}
            </option>
          ))}
        </select>
      </label>
      <p className="text-xs leading-5 text-muted-foreground">
        {t(
          "群成员可见历史问答、共享笔记和选中资料的标题及正文前 4000 字。修改对下一轮生效。"
        )}
      </p>
    </>
  )
  if (!id) {
    const agents = await listAgents()
    return (
      <PageLayout
        title={t("助手团队")}
        description={t("为一个项目固定分工，在同一处讨论、交办和核对结果。")}
      >
        {alert}
        <div className="grid gap-3 sm:grid-cols-2">
          {groups.map((g) => (
            <Link
              key={g.id}
              href={"/teams?id=" + g.id}
              className="card space-y-2 break-words hover:border-primary/40"
            >
              <h2 className="font-semibold">{g.name}</h2>
              <p className="text-sm text-muted-foreground">
                {g.members.map((m) => m.name).join(" · ")}
              </p>
            </Link>
          ))}
        </div>
        {agents.length < 2 ? (
          <div className="card">
            <Link className={link} href="/settings">
              {t("先在设置 → 助手建立至少两位助手")}
            </Link>
          </div>
        ) : (
          <form className="card grid gap-4 text-sm" action={changeTeam}>
            <input type="hidden" name="action" value="create" />
            <input type="hidden" name="id" value={randomUUID()} />
            <div className="grid gap-3 sm:grid-cols-2">
              <label>
                {t("团队名称")}
                <Input name="name" required maxLength={40} />
              </label>
              <label className="grid gap-1">
                {t("主助手")}
                <select aria-label={t("主助手")} name="lead">
                  {agents.map((a) => (
                    <option value={a.id} key={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <fieldset className="grid gap-2 sm:grid-cols-2">
              <legend className="mb-2">{t("加入成员（主助手自动加入）")}</legend>
              {agents.map((a) => (
                <label key={a.id} className="tile flex min-w-0 items-center gap-2 p-3">
                  <input type="checkbox" name="member" value={a.id} />
                  <span className="break-words">
                    {a.name} · {a.role}
                  </span>
                </label>
              ))}
            </fieldset>
            {shared}
            <Button type="submit">{t("创建团队")}</Button>
          </form>
        )}
      </PageLayout>
    )
  }
  if (!group) notFound()
  const turns = await teamHistory(owner.userId, id)
  const active = turns.some(
    (r) => !["completed", "cancelled", "failed"].includes(r.status)
  )
  const lead = group.members.find((m) => m.position === 0)
  return (
    <PageLayout
      title={group.name}
      actions={
        <Link className={link} href="/teams">
          {t("全部团队")}
        </Link>
      }
      description={group.members
        .map(
          (m) =>
            (m.position === 0 ? t("主助手") + " · " : "") + m.name + "（" + m.role + "）"
        )
        .join(" / ")}
    >
      {alert}
      <details className="card text-sm">
        <summary className="cursor-pointer font-medium">
          {t("项目资料 · 第 {0} 版", group.revision)}
        </summary>
        <form className="mt-4 grid gap-4" key={group.revision} action={changeTeam}>
          <input type="hidden" name="action" value="update" />
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="revision" value={group.revision} />
          {shared}
          <Button type="submit" variant="outline">
            {t("保存共享资料")}
          </Button>
        </form>
      </details>
      {lead && group.members.length >= 2 ? (
        <TeamComposer
          key={id}
          id={id}
          revision={group.revision}
          request={randomUUID()}
          members={group.members.map(({ id, name }) => ({ id, name }))}
          active={active}
        />
      ) : (
        <p>{t("成员已移除，请重新建组")}</p>
      )}
      <section className="space-y-5" aria-label={t("群聊记录")}>
        {[...turns].reverse().map((row) => (
          <article
            className="card space-y-4 text-sm [overflow-wrap:anywhere]"
            key={row.id}
          >
            <header className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-muted-foreground">
                @{row.name} · {t("项目资料 · 第 {0} 版", row.revision)}
              </span>
              <Link className={link} href={"/tasks?task=" + row.id}>
                {t("查看任务")}
              </Link>
            </header>
            <p className="rounded-xl bg-primary/5 p-3 font-medium whitespace-pre-wrap">
              {row.goal}
            </p>
            {row.reports.map((r) => (
              <div key={r.stage} className="space-y-1 border-l-2 border-primary/30 pl-3">
                <h3 className="font-semibold">
                  {r.name} · {t(stageLabels[r.stage])}
                </h3>
                <p className="leading-6 whitespace-pre-wrap">
                  {r.status === "completed" ? r.text : t("未完成：{0}", t(r.text))}
                </p>
                {r.receipt && (
                  <p className="text-xs text-muted-foreground">
                    {t("回执 {0}", r.receipt)}
                  </p>
                )}
              </div>
            ))}
            {!row.reports.length && (
              <p className="leading-6 whitespace-pre-wrap">
                {row.summary ??
                  (row.error
                    ? t(row.error)
                    : row.status === "cancelled"
                      ? t("已取消")
                      : t("处理中"))}
              </p>
            )}
          </article>
        ))}
      </section>
    </PageLayout>
  )
}
