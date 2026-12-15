import { ContinueTask } from "./continue"
import Link from "next/link"
import { headers } from "next/headers"
import { redirect } from "next/navigation"
import { revalidatePath } from "next/cache"
import { ArrowUpRight, CircleCheck, Clock3, Inbox, Sun } from "lucide-react"
import { getLocale, getT } from "@/lib/i18n/server"
import { requireOwner } from "@/lib/auth"
import { HttpError } from "@/lib/errors"
import { activityFor, briefSchedule, briefText, saveBrief } from "@/lib/activity"
import { PageLayout } from "@/components/page-header"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"

async function scheduleBrief(form: FormData) {
  "use server"
  const { userId } = await requireOwner(await headers())
  await saveBrief(
    userId,
    form.get("action") === "stop"
      ? null
      : { time: form.get("time"), locale: await getLocale() }
  )
  revalidatePath("/activity")
  redirect("/activity?saved=1")
}

export default async function ActivityPage({
  searchParams,
}: {
  searchParams: Promise<{ saved?: string; all?: string }>
}) {
  const owner = await requireOwner(await headers()).catch((e) => {
    if (e instanceof HttpError && e.status === 401) redirect("/login")
    throw e
  })
  const { saved, all } = await searchParams
  const [t, locale, items, brief] = await Promise.all([
    getT(),
    getLocale(),
    activityFor(owner.userId, new Date(), all),
    briefSchedule(owner.userId),
  ])
  const sections = [
    {
      key: "decide",
      title: t("待我决定"),
      empty: t("暂时没有需要你处理的事。"),
      icon: Inbox,
    },
    {
      key: "watch",
      title: t("持续关注"),
      empty: t("在资料库添加跟进，或创建一个长期目标。"),
      icon: Clock3,
    },
    {
      key: "done",
      title: t("近 24 小时已完成"),
      empty: t("最近完成的任务和跟进会显示在这里。"),
      icon: CircleCheck,
    },
  ] as const
  return (
    <PageLayout
      title={t("活动中心")}
      description={
        new Intl.DateTimeFormat(locale, {
          dateStyle: "full",
          timeZone: owner.timeZone,
        }).format(new Date()) +
        " · " +
        owner.timeZone
      }
    >
      <section className="card space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <Sun className="size-5 text-primary" aria-hidden="true" />
          <h2 className="font-semibold">{t("每日简报")}</h2>
          {brief && (
            <span className="rounded-full bg-elevated px-2.5 py-1 text-xs">
              {t("每天 {0} 发到对话", brief.time)}
            </span>
          )}
        </div>
        <p className="text-sm leading-6 [overflow-wrap:anywhere]">
          {briefText(items, t)}
        </p>
        <details>
          <summary className="cursor-pointer text-sm text-primary">
            {brief ? t("调整简报时间") : t("在对话里接收简报")}
          </summary>
          <form action={scheduleBrief} className="mt-3 flex flex-wrap items-end gap-3">
            <label className="space-y-1 text-sm">
              {t("发送时间（{0}）", owner.timeZone)}
              <Input
                type="time"
                name="time"
                required
                defaultValue={brief?.time ?? "08:00"}
              />
            </label>
            <Button type="submit" name="action" value="save">
              {brief ? t("保存") : t("启用简报")}
            </Button>
            {brief && (
              <Button
                type="submit"
                variant="outline"
                name="action"
                value="stop"
                formNoValidate
              >
                {t("停用简报")}
              </Button>
            )}
          </form>
        </details>
        {saved && (
          <p role="status" className="text-sm text-muted-foreground">
            {brief ? t("已保存简报时间") : t("已停用简报")}
          </p>
        )}
      </section>
      {sections.map(({ key, title, empty, icon: Icon }) => {
        const entries = items[key],
          total = entries[0]?.total ?? 0
        return (
          <section key={key} id={key} aria-label={title} className="space-y-3">
            <h2 className="flex items-center gap-2 text-base font-semibold">
              <Icon aria-hidden="true" className="size-4 text-muted-foreground" />
              {title}
              <span className="text-sm font-normal text-muted-foreground tabular-nums">
                {total}
              </span>
            </h2>
            {!entries.length ? (
              <p className="text-sm text-muted-foreground">{empty}</p>
            ) : (
              <div className="card divide-y divide-hairline py-0">
                {entries.map((row) => (
                  <div key={row.href}>
                    <Link
                      href={row.href}
                      className="group flex items-center justify-between gap-3 py-3.5 focus-visible:outline-primary"
                    >
                      <span className="min-w-0 space-y-1">
                        <span className="block text-sm font-medium [overflow-wrap:anywhere] group-hover:text-primary">
                          {row.title}
                        </span>
                        <span className="block text-xs leading-5 text-muted-foreground">
                          {t(row.advice)}
                        </span>
                      </span>
                      <ArrowUpRight
                        aria-hidden="true"
                        className="size-4 shrink-0 text-muted-foreground group-hover:text-primary"
                      />
                    </Link>
                    {key !== "done" && row.href.startsWith("/tasks?task=") && (
                      <ContinueTask id={row.href.slice("/tasks?task=".length)} />
                    )}
                  </div>
                ))}
              </div>
            )}
            {total > 10 && (
              <Link
                className="text-sm text-primary"
                href={
                  all === key ? "/activity#" + key : "/activity?all=" + key + "#" + key
                }
              >
                {all === key ? t("只看前 10 项") : t("查看全部 {0} 项", total)}
              </Link>
            )}
          </section>
        )
      })}
    </PageLayout>
  )
}
