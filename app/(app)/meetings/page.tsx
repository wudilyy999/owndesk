import Link from "next/link"
import { headers } from "next/headers"
import { notFound, redirect } from "next/navigation"
import { getT } from "@/lib/i18n/server"
import { listConnections } from "@/lib/connections"
import { listEntries } from "@/lib/library"
import { briefing } from "@/lib/meetings"
import { requireOwner } from "@/lib/auth"
import { HttpError } from "@/lib/errors"
import { PageLayout } from "@/components/page-header"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { updateMeeting } from "./actions"
const link = "text-primary hover:underline text-sm"
const messages: Record<string, string> = {
  followup: "已保存行动项，相同事项沿用原跟进",
  saved: "日程已核对",
  pending: "尚未取得完整回执，请核对原日程",
  rejected: "日历拒绝了请求，请检查授权再试",
}
export default async function Meetings({
  searchParams,
}: {
  searchParams: Promise<{ id?: string; status?: string; error?: string; point?: string }>
}) {
  const { userId } = await requireOwner(await headers()).catch((e) => {
    if (e instanceof HttpError && e.status === 401) redirect("/login")
    throw e
  })
  const { id, status, error, point } = await searchParams,
    t = await getT()
  if (!id) {
    const rows = await listEntries(userId)
    return (
      <PageLayout
        title={t("会议准备与跟进")}
        description={t("选择一条项目记录、日程或会议笔记，整理会前要点，安排会后跟进。")}
        actions={
          <Link className={link} href="/library">
            {t("导入日程或会议记录")}
          </Link>
        }
      >
        <section className="card divide-y divide-border">
          {!rows.length && <p>{t("请先在资料库保存会议材料")}</p>}
          {rows.map((r) => (
            <Link
              key={r.id}
              href={"/meetings?id=" + encodeURIComponent(r.id)}
              className="block py-3 text-sm break-words hover:underline"
            >
              {r.title}
            </Link>
          ))}
        </section>
      </PageLayout>
    )
  }
  if (typeof id !== "string") notFound()
  const [{ meeting, materials, points, actions }, connected] = await Promise.all([
    briefing(userId, id).catch((e) => {
      if (e instanceof HttpError && e.status === 404) notFound()
      throw e
    }),
    listConnections(userId),
  ])
  const calendars = connected.filter(
    (c) =>
      c.kind === "google" &&
      c.enabled &&
      c.authorized &&
      ["calendar_list", "calendar_create"].every((name) =>
        c.tools.some((v: { name: string }) => v.name === name)
      )
  )
  const selected = point === undefined ? undefined : points[Number(point)]
  const notice =
    typeof status === "string" && Object.hasOwn(messages, status)
      ? messages[status]
      : null
  return (
    <PageLayout
      title={meeting.title}
      description={t("会议准备与跟进")}
      actions={
        <Link href="/meetings" className={link}>
          {t("换一场会议")}
        </Link>
      }
    >
      <section className="card space-y-3 text-sm">
        <h2 className="text-lg font-semibold">{t("会前要点")}</h2>
        {points.length === 0 && (
          <p className="text-muted-foreground">
            {t("尚未找到明确议题或行动项，可展开下方材料核对。")}
          </p>
        )}
        {points.map((p, i) => (
          <article key={i} className="tile space-y-2 p-3 [overflow-wrap:anywhere]">
            <p>{p.line}</p>
            <div className="flex flex-wrap justify-between gap-2">
              <a className={link} href={p.origin}>
                {t("来源：{0}", p.title)}
              </a>
              <Link
                className={link}
                href={"/meetings?id=" + encodeURIComponent(id) + "&point=" + i + "#new"}
              >
                {t("转为行动项")}
              </Link>
            </div>
          </article>
        ))}
        <details>
          <summary className="cursor-pointer font-medium">
            {t("核对材料（{0}）", materials.length)}
          </summary>
          {materials.map((m) => (
            <div key={m.origin} className="mt-3 space-y-2 [overflow-wrap:anywhere]">
              <a href={m.origin} className={link}>
                {m.title}
              </a>
              <p className="whitespace-pre-wrap">{m.body}</p>
            </div>
          ))}
        </details>
      </section>
      <section className="space-y-3 text-sm" id="followups">
        <h2 className="text-lg font-semibold">{t("会后跟进")}</h2>
        {typeof error === "string" && (
          <p role="alert" className="text-destructive">
            {t(error)}
          </p>
        )}
        {notice && <p role="status">{t(notice)}</p>}
        {actions.map(({ action: a, done }) => (
          <article key={a.id} className="card space-y-3 [overflow-wrap:anywhere]">
            <div className="flex flex-wrap gap-2">
              <strong>{a.title}</strong>
              <span>
                {a.assignee} · {a.due}
              </span>
            </div>
            <p className="whitespace-pre-wrap text-muted-foreground">{a.evidence}</p>
            {!a.followupId ? (
              <p>{t("跟进已删除")}</p>
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-3">
                  <Link className={link} href={"/library?entry=" + a.followupId}>
                    {t(done ? "跟进已完成" : "查看跟进")}
                  </Link>
                  <a href={"/api/meetings/" + a.id + "/calendar"} className={link}>
                    {t("下载日历文件")}
                  </a>
                </div>
                {a.calendarStatus === "saved" ? (
                  <p>{t("已加入 Google 日历")}</p>
                ) : (
                  <>
                    {a.calendarStatus === "pending" && (
                      <p>{t("日程待核对，只查询原记录。")}</p>
                    )}
                    {a.calendarStatus === "rejected" && <p>{t(messages.rejected)}</p>}
                    {calendars
                      .filter(
                        (c) => a.calendarStatus !== "pending" || a.connectionId === c.id
                      )
                      .map((c) => (
                        <form action={updateMeeting} key={c.id}>
                          <input type="hidden" name="action" value="calendar" />
                          <input type="hidden" name="meetingId" value={id} />
                          <input type="hidden" name="item" value={a.id} />
                          <input type="hidden" name="connection" value={c.id} />
                          <input type="hidden" name="revision" value={c.revision} />
                          <Button type="submit" variant="outline" size="sm">
                            {t(
                              a.calendarStatus === "pending"
                                ? "核对原日程 · {0}"
                                : "加入日历 · {0}",
                              c.name
                            )}
                          </Button>
                        </form>
                      ))}
                  </>
                )}
              </>
            )}
          </article>
        ))}
        <form
          action={updateMeeting}
          key={selected?.line ?? "new"}
          className="card grid gap-4"
          id="new"
        >
          <input type="hidden" name="meetingId" value={id} />
          <label>
            {t("行动项")}
            <Input
              name="title"
              maxLength={180}
              required
              defaultValue={selected?.line.slice(0, 180)}
            />
          </label>
          <div className="grid min-w-0 gap-3 sm:grid-cols-2">
            <label>
              {t("责任人")}
              <Input name="assignee" required maxLength={100} />
            </label>
            <label>
              {t("截止日期")}
              <Input name="due" type="date" required />
            </label>
          </div>
          <label>
            {t("会议依据或结论")}
            <Textarea
              name="evidence"
              maxLength={2000}
              required
              defaultValue={
                selected
                  ? (
                      selected.title +
                      "\n" +
                      selected.line +
                      "\n" +
                      selected.origin
                    ).slice(0, 2000)
                  : ""
              }
            />
          </label>
          <p className="text-xs text-muted-foreground">
            {t(
              "保存后加入活动中心。日历需要单独选择，按截止日创建全天事件，不邀请参会人。"
            )}
          </p>
          <Button type="submit">{t("保存会后跟进")}</Button>
        </form>
      </section>
    </PageLayout>
  )
}
