"use client"
import { useState, useEffect } from "react"
import { useRouter } from "next/navigation"
import { useT } from "@/lib/i18n/client"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { changeTeam } from "./actions"

export function TeamComposer({
  members,
  id,
  request,
  revision,
  active,
}: {
  members: { id: string; name: string }[]
  id: string
  revision: number
  request: string
  active: boolean
}) {
  const t = useT(),
    router = useRouter()
  const [assignee, assign] = useState(members[0].id),
    [reviewer, review] = useState("")
  useEffect(() => {
    if (!active) return
    const tick = setInterval(() => {
      if (!document.hidden) router.refresh()
    }, 2500)
    return () => clearInterval(tick)
  }, [active, router])
  if (active)
    return (
      <p role="status" className="card text-sm">
        {t("本轮处理中，可以在任务详情查看进度或停止。")}
      </p>
    )
  return (
    <form action={changeTeam} className="card grid gap-4 text-sm">
      <input type="hidden" name="action" value="send" />
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="revision" value={revision} />
      <input type="hidden" name="request" value={request} />
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="grid gap-1">
          {t("点名交给")}
          <select
            name="agent"
            value={assignee}
            onChange={(e) => {
              assign(e.target.value)
              if (reviewer === e.target.value) review("")
            }}
          >
            {members.map((m) => (
              <option key={m.id} value={m.id}>
                @{m.name}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1">
          {t("独立复核")}
          <select
            name="reviewer"
            value={reviewer}
            onChange={(e) => review(e.target.value)}
          >
            <option value="">{t("本轮不复核")}</option>
            {members
              .filter((m) => m.id !== assignee)
              .map((m) => (
                <option key={m.id} value={m.id}>
                  @{m.name}
                </option>
              ))}
          </select>
        </label>
      </div>
      {reviewer && (
        <p className="text-muted-foreground">
          {t("复核后由 {0} 汇总分歧。复核与汇总分别计费。", members[0].name)}
        </p>
      )}
      <Textarea
        name="goal"
        required
        maxLength={8000}
        aria-label={t("群聊消息")}
        placeholder={t("交代背景、要求和你希望收到的结果…")}
      />
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button type="submit" name="mode" value="discuss">
          {t("发送讨论")}
        </Button>
        <Button type="submit" name="mode" value="work" variant="outline">
          {t("交办任务")}
        </Button>
      </div>
      <p className="text-xs leading-5 text-muted-foreground">
        {t("讨论只分析群内材料。交办可操作电脑，沿用设置里的任务权限。")}
      </p>
    </form>
  )
}
