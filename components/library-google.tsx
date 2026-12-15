"use client"
import { useActionState } from "react"
import {
  previewMailFile,
  previewGoogle,
  updateLibrary,
  projectAction,
} from "@/app/(app)/library/actions"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { useT } from "@/lib/i18n/client"

function FilePreview({ draft }: { draft: import("@/lib/library-google").LibraryDraft }) {
  const t = useT()
  const [file, action, busy] = useActionState(previewMailFile, {
    name: "",
    text: "",
    message: "",
  })
  return (
    <div className="space-y-2 border-t border-hairline pt-3 text-sm">
      <form action={action} className="flex flex-wrap gap-2">
        <input type="hidden" name="connection" value={draft.connection} />
        <input type="hidden" name="revision" value={draft.revision} />
        <input type="hidden" name="id" value={draft.messageId} />
        <select
          className="min-w-0 flex-1 basis-48"
          name="part"
          aria-label={t("邮件附件")}
        >
          {draft.files?.map((f) => (
            <option key={f.part} value={f.part}>
              {f.name}
            </option>
          ))}
        </select>
        <Button type="submit" disabled={busy} variant="outline">
          {busy ? t("正在读取…") : t("预览附件正文")}
        </Button>
      </form>
      {file.message && <p role="status">{t(file.message)}</p>}
      {file.text && (
        <form action={updateLibrary} className="grid gap-2" key={file.name + file.text}>
          <input type="hidden" name="action" value="save" />
          <input type="hidden" name="kind" value="note" />
          <Input
            name="title"
            defaultValue={file.name}
            maxLength={180}
            aria-label={t("附件标题")}
          />
          <Textarea
            name="body"
            defaultValue={file.text}
            maxLength={8000}
            aria-label={t("附件正文")}
          />
          <Button type="submit" variant="outline">
            {t("保存附件文字到资料库")}
          </Button>
        </form>
      )}
    </div>
  )
}

export function WatchCondition({ value = "reply" }: { value?: string }) {
  const t = useT()
  return (
    <label className="block min-w-0 space-y-1.5 text-sm">
      <span className="block text-muted-foreground">{t("跟进完成条件")}</span>
      <select className="w-full" name="completion" defaultValue={value}>
        <option value="reply">{t("收到新回复")}</option>
        <option value="quote">{t("收到明确报价")}</option>
        <option value="manual">{t("手动标记完成")}</option>
      </select>
      <span className="block text-xs text-muted-foreground">
        {t(
          "报价需在新回复正文中单独列明，如“报价：8 万元”或“Quote: USD 500”。附件请手动核对。"
        )}
      </span>
    </label>
  )
}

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
              {!!d.files?.length && <FilePreview draft={d} key={d.messageId} />}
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
                      {t("未完成时的提醒日期")}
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
                  <div className="sm:col-span-3">
                    <WatchCondition />
                  </div>
                  <p className="text-xs text-muted-foreground sm:col-span-3">
                    {t(
                      "跟踪后，助手能看到本会话的正文和后续回复。完成跟进后仍会同步，直到你停止。"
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
