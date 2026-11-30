"use client"
import { useActionState } from "react"
import { previewGoogle, updateLibrary, projectAction } from "@/app/(app)/library/actions"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { useT } from "@/lib/i18n/client"

export function GoogleImport({
  connections,
  people,
}: {
  people: { id: string; name: string }[]
  connections: { id: string; name: string }[]
}) {
  const t = useT()
  const [state, action, pending] = useActionState(previewGoogle, {
    drafts: [],
    message: "",
  })
  return (
    <details className="card open:space-y-4">
      <summary className="text-base font-semibold tracking-tight">
        {t("从 Gmail 或 Google 日历挑选资料")}
      </summary>
      {connections.length ? (
        <>
          <form action={action} className="grid gap-2 sm:grid-cols-[1fr_1fr_2fr_auto]">
            <select name="connection" aria-label={t("Google 连接")}>
              {connections.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <select name="kind" aria-label={t("外部资料类型")}>
              <option value="mail">{t("邮件正文")}</option>
              <option value="calendar">{t("未来七天的日程")}</option>
            </select>
            <Input
              name="query"
              maxLength={180}
              aria-label={t("邮件搜索条件")}
              placeholder={t("邮件搜索条件（可留空）")}
            />
            <Button type="submit" variant="outline" disabled={pending}>
              {pending ? t("正在读取…") : t("预览")}
            </Button>
          </form>
          {state.message && (
            <p role="status" className="text-sm text-muted-foreground">
              {t(state.message)}
            </p>
          )}
          {state.drafts.map((d, i) => (
            <div
              key={d.origin + d.title + i}
              className="space-y-3 rounded-xl border border-border/80 p-4"
            >
              <form className="grid gap-2" action={updateLibrary}>
                <input type="hidden" name="action" value="save" />
                <Input
                  name="title"
                  aria-label={t("导入标题")}
                  defaultValue={d.title}
                  maxLength={180}
                />
                <Textarea
                  name="body"
                  aria-label={t("导入正文")}
                  defaultValue={[d.body, d.origin].filter(Boolean).join("\n")}
                  maxLength={8000}
                />
                <div className="flex flex-wrap gap-2">
                  <select aria-label={t("保存为")} name="kind">
                    <option value="note">{t("共享笔记")}</option>
                    <option value="followup">{t("待跟进")}</option>
                  </select>
                  <Button type="submit" variant="outline">
                    {t("保存这一条")}
                  </Button>
                </div>
              </form>
              {d.thread && (
                <form
                  action={projectAction}
                  className="grid gap-3 border-t border-hairline pt-3 text-sm sm:grid-cols-3"
                >
                  <input type="hidden" name="action" value="watch" />
                  <input type="hidden" name="thread" value={d.thread} />
                  <input type="hidden" name="connection" value={d.connection} />
                  <label className="space-y-1.5">
                    <span className="block text-muted-foreground">{t("项目名称")}</span>
                    <Input name="title" required maxLength={180} defaultValue={d.title} />
                  </label>
                  <label className="space-y-1.5">
                    <span className="block text-muted-foreground">
                      {t("未回复时的提醒日期")}
                    </span>
                    <Input name="due" type="date" />
                  </label>
                  <label className="space-y-1.5">
                    <span className="block text-muted-foreground">{t("提醒到")}</span>
                    <select name="agent" className="w-full">
                      <option value="">{t("只记在清单")}</option>
                      {people.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <p className="text-xs text-muted-foreground sm:col-span-3">
                    {t(
                      "将此邮件会话的正文与后续回复共享给你的助手；收到新回复时结束催办。"
                    )}
                  </p>
                  <div className="sm:col-span-3">
                    <Button type="submit" variant="outline">
                      {t("跟踪此会话")}
                    </Button>
                  </div>
                </form>
              )}
            </div>
          ))}
        </>
      ) : (
        <a
          className="text-sm text-primary underline-offset-4 hover:underline"
          href="/settings?section=apps"
        >
          {t("去设置连接 Google 账号")}
        </a>
      )}
    </details>
  )
}
