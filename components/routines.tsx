"use client"
// Adapted from the pinned MIT upstream components/routines/routines-view.tsx (MIT): plan editor,
// five schedule choices, enable/manual-run actions and run-history navigation.
import { PageLayout } from "@/components/page-header"
import { useState } from "react"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { describeSchedule } from "@/lib/schedule"
import type { RoutinePlan, routineOverview } from "@/lib/routines"
import { ScheduleFields } from "@/components/schedule-fields"
import { ReportComparison } from "@/components/report-comparison"
import { translateMessage, useLocale, useT } from "@/lib/i18n/client"

type Overview = Awaited<ReturnType<typeof routineOverview>>
const selectClass = "field h-9 px-2"
const statusLabels: Record<string, string> = {
  queued: "已排队",
  running: "执行中",
  waiting_user: "等待你处理",
  needs_review: "待复核",
  verifying: "检查成果",
  completed: "已完成",
  ok: "已完成",
  cancelled: "已停止",
  stopped: "已停止",
  failed: "失败",
  skipped: "已跳过",
}

export function Routines({
  initial,
  followup,
}: {
  initial: Overview
  followup?: string
}) {
  const t = useT()
  const locale = useLocale()

  const [data, setData] = useState(initial)
  const [webhook, setWebhook] = useState<{ url: string; token: string } | null>(null)
  const empty: RoutinePlan = {
    name: "",
    agentId: data.agents[0]?.id ?? "",
    prompt: "",
    schedule: { kind: "daily", time: "09:00" },
    timeZone: data.ownerTimeZone,
    enabled: true,
    missedRunPolicy: "latest",
    dateRange: "none",
    completionContract: { requireHumanReview: false },
    budget: {},
    delegateAgentIds: [],
  }
  const [draft, setDraft] = useState<RoutinePlan>(() => {
    if (!followup) return empty
    const entry = initial.followups.find((f) => f.id === followup)
    return {
      ...empty,
      name: entry?.title.slice(0, 60) ?? "",
      prompt: t("根据当前进展起草一条跟进消息，交给我查看。"),
      eventTrigger: { kind: "followup_due", entryId: entry?.id ?? "", time: "09:00" },
    }
  })
  const due = draft.eventTrigger?.kind === "followup_due" ? draft.eventTrigger : null
  const conditionLabel = (key: string) =>
    t(
      key === "quote"
        ? "等待明确报价"
        : key === "reply"
          ? "等待新回复"
          : key === "manual"
            ? "等待手动完成"
            : "等待完成"
    )
  const mailbox = draft.eventTrigger?.kind === "mailbox" ? draft.eventTrigger : null
  const [editing, setEditing] = useState<{ id: string; version: number } | null>(null)
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [message, setMessage] = useState("")
  const set = <K extends keyof RoutinePlan>(key: K, value: RoutinePlan[K]) =>
    setDraft((old) => ({ ...old, [key]: value }))
  async function mutate(body: Record<string, unknown>) {
    setBusy(true)
    setError("")
    setMessage("")
    try {
      const response = await fetch("/api/routines", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      })
      const result = await response.json()
      if (!response.ok) throw new Error(translateMessage(result.error))
      if (body.action === "webhook") setWebhook(result)
      else setData(result)
      return true
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error))
      return false
    } finally {
      setBusy(false)
    }
  }
  const date = (value: string | null, zone: string) =>
    value
      ? new Date(value).toLocaleString(locale, { timeZone: zone, hour12: false })
      : t("无后续计划")
  return (
    <PageLayout
      title={t("定时任务")}
      description={t(
        "让助手按时间或在网页变化时自动做事，比如每天早上整理邮件、每周一出周报。"
      )}
    >
      {webhook && (
        <div role="status" className="panel space-y-2 p-3 text-xs">
          <p>{t("Webhook 地址：{0}", webhook.url)}</p>
          <p className="break-all">Bearer token：{webhook.token}</p>
          <p>{t("事件内容：{ id: 唯一事件编号, data: 事件内容 }")}</p>
          <Button size="sm" onClick={() => setWebhook(null)}>
            {t("收起令牌")}
          </Button>
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {message && (
        <p role="status" className="text-sm">
          {message}
        </p>
      )}
      <form
        aria-label={t("例程计划")}
        className="card space-y-4"
        onSubmit={async (event) => {
          event.preventDefault()
          if (
            await mutate(
              editing
                ? { action: "save", ...editing, input: draft }
                : { action: "create", input: draft }
            )
          ) {
            setEditing(null)
            setDraft(empty)
            setMessage(t("已保存，下次运行时生效。"))
          }
        }}
      >
        <h2 className="font-semibold">{editing ? t("编辑计划") : t("新建计划")}</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="space-y-2 text-sm">
            {t("名称")}
            <Input
              required
              maxLength={60}
              value={draft.name}
              onChange={(e) => set("name", e.target.value)}
            />
          </label>
          <label className="space-y-2 text-sm">
            {t("由哪个助手做")}
            <select
              aria-label={t("执行助手")}
              required
              className={selectClass}
              value={draft.agentId}
              onChange={(e) => set("agentId", e.target.value)}
            >
              <option value="" disabled>
                {t("选择助手")}
              </option>
              {data.agents.map((agent) => (
                <option key={agent.id} value={agent.id}>
                  {agent.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        <fieldset className="panel space-y-2 p-3 text-sm">
          <legend className="px-1">{t("可以请哪些助手帮忙（可选）")}</legend>
          <div className="flex flex-wrap gap-x-5 gap-y-2">
            {[
              ...data.agents,
              ...draft.delegateAgentIds
                .filter((id) => !data.agents.some((agent) => agent.id === id))
                .map((id) => ({ id, name: t("已删除的助手（取消勾选后保存）") })),
            ].map((agent) => (
              <label key={agent.id} className="flex items-center gap-2 break-all">
                <input
                  type="checkbox"
                  checked={draft.delegateAgentIds.includes(agent.id)}
                  onChange={(event) =>
                    set(
                      "delegateAgentIds",
                      event.target.checked
                        ? [...draft.delegateAgentIds, agent.id]
                        : draft.delegateAgentIds.filter((id) => id !== agent.id)
                    )
                  }
                />
                {agent.name}
              </label>
            ))}
          </div>
        </fieldset>
        <label className="block space-y-2 text-sm">
          {t("每次要做的工作")}
          <textarea
            required
            maxLength={4000}
            className="field min-h-24 p-3"
            value={draft.prompt}
            onChange={(e) => set("prompt", e.target.value)}
            placeholder={t("下载上一完整自然周报表，检查日期和字段，汇总变化。")}
          />
        </label>
        <div className="grid gap-4 sm:grid-cols-3">
          {!draft.eventTrigger && (
            <ScheduleFields
              draft={draft}
              set={(key, value) => setDraft((old) => ({ ...old, [key]: value }))}
            />
          )}
          <label className="block space-y-2">
            {t("触发方式")}
            <select
              aria-label={t("触发方式")}
              className={selectClass}
              value={draft.eventTrigger?.kind ?? "time"}
              onChange={(event) =>
                set(
                  "eventTrigger",
                  event.target.value === "time"
                    ? null
                    : event.target.value === "followup_due"
                      ? { kind: "followup_due", entryId: "", time: "09:00" }
                      : event.target.value === "mailbox"
                        ? {
                            kind: "mailbox",
                            connection: data.mailboxes[0]?.id ?? "",
                            address: "",
                            sender: "",
                          }
                        : event.target.value === "webhook"
                          ? { kind: "webhook" }
                          : {
                              kind: "url_change",
                              url: "https://example.com",
                              everyMinutes: 5,
                            }
                )
              }
            >
              <option value="time">{t("按时间")}</option>
              <option value="url_change">{t("网页内容变化")}</option>
              <option value="followup_due">{t("跟进到期仍未完成")}</option>
              <option value="mailbox">{t("专用邮箱收到新邮件")}</option>
              <option value="webhook">{t("外部事件")}</option>
            </select>
          </label>
          {due && (
            <>
              <label className="min-w-0 space-y-2">
                {t("跟进事项")}
                <select
                  aria-label={t("跟进事项")}
                  required
                  className={selectClass + " w-full min-w-0"}
                  value={due.entryId}
                  onChange={(e) =>
                    set("eventTrigger", { ...due, entryId: e.target.value })
                  }
                >
                  <option value="">{t("请选择有到期日期的未完成跟进")}</option>
                  {data.followups.map((f) => (
                    <option value={f.id} key={f.id}>
                      {f.due} · {f.title} · {conditionLabel(f.condition)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block space-y-2">
                {t("检查时间（{0}）", draft.timeZone)}
                <Input
                  type="time"
                  required
                  value={due.time}
                  onChange={(e) => set("eventTrigger", { ...due, time: e.target.value })}
                />
              </label>
              <p className="text-sm text-muted-foreground sm:col-span-3">
                {t(
                  "到期后仍未完成，才把标题和备注交给助手。每个到期日执行一次。关联邮件会先等同步成功。"
                )}{" "}
                <Link href="/library?view=open" className="underline">
                  {t("管理跟进")}
                </Link>
              </p>
            </>
          )}
          {mailbox && (
            <>
              <label className="block space-y-2">
                {t("专用邮箱连接")}
                <select
                  required
                  className={selectClass}
                  value={mailbox.connection}
                  onChange={(e) =>
                    set("eventTrigger", { ...mailbox, connection: e.target.value })
                  }
                >
                  <option value="">{t("选择 Google 连接")}</option>
                  {data.mailboxes.map((box) => (
                    <option value={box.id} key={box.id}>
                      {box.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block space-y-2">
                {t("助手收件地址")}
                <Input
                  required
                  type="email"
                  value={mailbox.address}
                  onChange={(e) =>
                    set("eventTrigger", { ...mailbox, address: e.target.value })
                  }
                />
              </label>
              <label className="block space-y-2">
                {t("你的转发地址")}
                <Input
                  required
                  type="email"
                  value={mailbox.sender}
                  onChange={(e) =>
                    set("eventTrigger", { ...mailbox, sender: e.target.value })
                  }
                />
              </label>
              <p className="text-xs text-muted-foreground sm:col-span-3">
                {t(
                  "选择已授权的独立 Gmail 账号。仅处理启用后来自指定地址且通过 Gmail 域名验证的新邮件，按上方的任务说明办理。"
                )}{" "}
                <Link className="underline" href="/settings?section=apps#connections">
                  {t("检查 Google 连接")}
                </Link>
              </p>
            </>
          )}
          {draft.eventTrigger?.kind === "url_change" && (
            <>
              <label className="block space-y-2">
                {t("监听地址")}
                <Input
                  type="url"
                  required
                  value={draft.eventTrigger.url}
                  onChange={(event) =>
                    set("eventTrigger", {
                      ...(draft.eventTrigger as {
                        kind: "url_change"
                        everyMinutes: number
                        url: string
                      }),
                      url: event.target.value,
                    })
                  }
                />
              </label>
              <label className="block space-y-2">
                {t("检查间隔（分钟）")}
                <Input
                  type="number"
                  min={1}
                  max={1440}
                  value={draft.eventTrigger.everyMinutes}
                  onChange={(event) =>
                    set("eventTrigger", {
                      ...(draft.eventTrigger as {
                        kind: "url_change"
                        everyMinutes: number
                        url: string
                      }),
                      everyMinutes: +event.target.value,
                    })
                  }
                />
              </label>
            </>
          )}
          <label className="space-y-2 text-sm">
            {t("日期范围")}
            <select
              aria-label={t("日期范围")}
              className={selectClass}
              value={draft.dateRange}
              onChange={(e) =>
                set("dateRange", e.target.value as RoutinePlan["dateRange"])
              }
            >
              <option value="none">{t("按任务说明")}</option>
              <option value="previous_week">{t("上一完整自然周（周一至周日）")}</option>
            </select>
          </label>
        </div>
        <details className="space-y-3 text-sm">
          <summary className="cursor-pointer">{t("结果检查和花费上限（可选）")}</summary>
          <label className="block space-y-2">
            {t("要交付的 CSV 文件（不填就不检查）")}
            <Input
              value={draft.completionContract.artifact?.path ?? ""}
              onChange={(e) =>
                set("completionContract", {
                  ...draft.completionContract,
                  artifact: e.target.value
                    ? {
                        ...(draft.completionContract.artifact ?? {
                          requiredColumns: ["date", "amount"],
                          minRows: 1,
                          dateColumn: "date",
                        }),
                        path: e.target.value,
                      }
                    : undefined,
                })
              }
            />
          </label>
          <p className="text-xs text-muted-foreground">
            {t("会检查文件里有 date 和 amount 两列，日期在本次范围内。")}
          </p>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={!!draft.completionContract.comparison}
              onChange={(event) => {
                if (event.target.checked) {
                  setDraft((old) => ({
                    ...old,
                    dateRange: "previous_week",
                    completionContract: {
                      ...old.completionContract,
                      artifact: {
                        ...(old.completionContract.artifact ?? {
                          path: "report.csv",
                          requiredColumns: ["date", "amount"],
                          minRows: 1,
                        }),
                        dateColumn: old.completionContract.artifact?.dateColumn ?? "date",
                      },
                      comparison: {
                        baseline: {
                          path: "baseline.csv",
                          requiredColumns: ["date", "amount"],
                          minRows: 1,
                          dateColumn: "date",
                        },
                        valueColumn: "amount",
                        kind: "percent",
                        threshold: "10",
                        direction: "any",
                        notify: "on_change",
                      },
                    },
                  }))
                } else
                  set("completionContract", {
                    ...draft.completionContract,
                    comparison: undefined,
                  })
              }}
            />
            {t("比较前后两周报表")}
          </label>
          {draft.completionContract.comparison && (
            <div
              aria-label={t("报表比较规则")}
              className="grid gap-3 border-l pl-4 sm:grid-cols-2"
            >
              <label className="space-y-2">
                {t("基期 CSV 路径")}
                <Input
                  required
                  value={draft.completionContract.comparison.baseline.path}
                  onChange={(e) =>
                    set("completionContract", {
                      ...draft.completionContract,
                      comparison: {
                        ...draft.completionContract.comparison!,
                        baseline: {
                          ...draft.completionContract.comparison!.baseline,
                          path: e.target.value,
                        },
                      },
                    })
                  }
                />
              </label>
              <label className="space-y-2">
                {t("求和数值列")}
                <Input
                  required
                  value={draft.completionContract.comparison.valueColumn}
                  onChange={(e) =>
                    set("completionContract", {
                      ...draft.completionContract,
                      comparison: {
                        ...draft.completionContract.comparison!,
                        valueColumn: e.target.value,
                      },
                    })
                  }
                />
              </label>
              <label className="space-y-2">
                {t("比较方式")}
                <select
                  aria-label={t("比较方式")}
                  className={selectClass}
                  value={draft.completionContract.comparison.kind}
                  onChange={(e) =>
                    set("completionContract", {
                      ...draft.completionContract,
                      comparison: {
                        ...draft.completionContract.comparison!,
                        kind: e.target.value as "absolute" | "percent",
                      },
                    })
                  }
                >
                  <option value="percent">{t("百分比变化幅度")}</option>
                  <option value="absolute">{t("差额绝对值")}</option>
                </select>
              </label>
              <label className="space-y-2">
                {t("变化阈值")}
                <Input
                  required
                  inputMode="decimal"
                  value={draft.completionContract.comparison.threshold}
                  onChange={(e) =>
                    set("completionContract", {
                      ...draft.completionContract,
                      comparison: {
                        ...draft.completionContract.comparison!,
                        threshold: e.target.value,
                      },
                    })
                  }
                />
              </label>
              <label className="space-y-2">
                {t("变化方向")}
                <select
                  aria-label={t("变化方向")}
                  className={selectClass}
                  value={draft.completionContract.comparison.direction}
                  onChange={(e) =>
                    set("completionContract", {
                      ...draft.completionContract,
                      comparison: {
                        ...draft.completionContract.comparison!,
                        direction: e.target.value as "any" | "increase" | "decrease",
                      },
                    })
                  }
                >
                  <option value="any">{t("任意方向")}</option>
                  <option value="increase">{t("增加")}</option>
                  <option value="decrease">{t("减少")}</option>
                </select>
              </label>
              <label className="space-y-2">
                {t("完成通知")}
                <select
                  aria-label={t("完成通知")}
                  className={selectClass}
                  value={draft.completionContract.comparison.notify}
                  onChange={(e) =>
                    set("completionContract", {
                      ...draft.completionContract,
                      comparison: {
                        ...draft.completionContract.comparison!,
                        notify: e.target.value as "always" | "on_change",
                      },
                    })
                  }
                >
                  <option value="on_change">{t("仅达到变化条件时")}</option>
                  <option value="always">{t("每次完成")}</option>
                </select>
              </label>
              <p className="text-xs text-muted-foreground sm:col-span-2">
                {t("拿上周和再前一周的合计比较。文件缺失或数字有问题时也会提醒你。")}
              </p>
            </div>
          )}
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={draft.completionContract.requireHumanReview}
              onChange={(e) =>
                set("completionContract", {
                  ...draft.completionContract,
                  requireHumanReview: e.target.checked,
                })
              }
            />
            {t("成果需要我确认")}
          </label>
          <label className="block space-y-2">
            {t("最多操作几步")}
            <Input
              type="number"
              min={1}
              max={200}
              placeholder={t("留空不限")}
              value={draft.budget.maxSteps ?? ""}
              onChange={(e) => {
                const { maxSteps: _old, ...rest } = draft.budget
                void _old
                set(
                  "budget",
                  e.target.value ? { ...rest, maxSteps: Number(e.target.value) } : rest
                )
              }}
            />
          </label>
        </details>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={draft.enabled}
            onChange={(e) => set("enabled", e.target.checked)}
          />
          {t("启用计划")}
        </label>
        <div className="flex flex-wrap gap-3">
          <Button type="submit" disabled={busy || !data.agents.length}>
            {editing ? t("保存计划") : t("创建计划")}
          </Button>
          {editing && (
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setEditing(null)
                setDraft(empty)
              }}
            >
              {t("取消编辑")}
            </Button>
          )}
        </div>
        {!data.agents.length && (
          <p className="text-sm">
            {t("先到")}
            <Link href="/settings" className="underline">
              {t("设置")}
            </Link>
            {t("连接模型并创建助手。")}
          </p>
        )}
      </form>
      <section aria-label={t("已保存计划")} className="card space-y-4">
        <h2 className="font-semibold">{t("已保存计划")}</h2>
        {!data.routines.length && (
          <p className="text-sm text-muted-foreground">
            {t("还没有例程，创建一条计划开始重复工作。")}
          </p>
        )}
        {data.routines.map((routine) => (
          <article
            key={routine.id}
            id={"routine-" + routine.id}
            className="tile space-y-3 p-4"
          >
            <h3 className="font-medium">
              {routine.name}
              <span className="ml-3 text-xs text-muted-foreground">
                v{routine.planVersion} · {routine.enabled ? t("已启用") : t("已暂停")}
              </span>
            </h3>
            <p className="text-sm">
              {routine.agentName} ·{" "}
              {!routine.eventTrigger && describeSchedule(routine.schedule, t) + " · "}
              {routine.timeZone}
            </p>
            <p className="text-sm text-muted-foreground">
              {t(
                "交接：{0}",
                routine.delegateAgentIds.length
                  ? routine.delegateAgentIds
                      .map(
                        (id) => data.agents.find((agent) => agent.id === id)?.name ?? id
                      )
                      .join("、")
                  : t("关闭")
              )}
            </p>
            <div className="text-sm text-muted-foreground">
              {!routine.eventTrigger &&
                t("下次：{0}", date(routine.nextRunAt, routine.timeZone))}
              {routine.eventTrigger?.kind === "followup_due" && (
                <FollowupStatus
                  data={data}
                  plan={routine}
                  trigger={routine.eventTrigger}
                />
              )}
              {routine.eventTrigger && routine.eventTrigger.kind !== "followup_due" && (
                <p className="text-xs">
                  {routine.eventTrigger.kind === "mailbox"
                    ? t(
                        "收件：{0} · 来自 {1}",
                        routine.eventTrigger.address,
                        routine.eventTrigger.sender
                      )
                    : routine.eventTrigger.kind === "url_change"
                      ? t("监听 {0}", routine.eventTrigger.url)
                      : t("外部事件触发")}
                </p>
              )}
              {routine.eventTrigger?.kind === "mailbox" && routine.lastError && (
                <span role="alert" className="block text-destructive">
                  {t(routine.lastError)}{" "}
                  <Link href="/settings?section=apps#connections" className="underline">
                    {t("检查 Google 连接")}
                  </Link>
                </span>
              )}
              {routine.eventTrigger?.kind === "webhook" && (
                <Button
                  size="sm"
                  disabled={busy}
                  onClick={() => void mutate({ action: "webhook", id: routine.id })}
                >
                  {t("生成事件令牌")}
                </Button>
              )}
              {routine.schedule.kind === "once" && !routine.enabled
                ? t("；已受理任务见下方历史。")
                : ""}
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => {
                  setEditing({ id: routine.id, version: routine.planVersion })
                  setDraft({ ...routine, agentId: routine.agentId!, squadId: undefined })
                  setMessage("")
                }}
              >
                {t("编辑 {0}", routine.name)}
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={async () => {
                  if (
                    await mutate({
                      action: "enabled",
                      id: routine.id,
                      version: routine.planVersion,
                      enabled: !routine.enabled,
                    })
                  )
                    setMessage(t("已更新启用状态。已受理任务保持不变。"))
                }}
              >
                {routine.enabled ? t("暂停") : t("启用")} {routine.name}
              </Button>
              {routine.eventTrigger?.kind !== "followup_due" && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={async () => {
                    const key = `personal-agent:routine-run:${routine.id}`
                    try {
                      let requestId = sessionStorage.getItem(key)
                      if (!requestId) {
                        requestId = crypto.randomUUID()
                        sessionStorage.setItem(key, requestId)
                      }
                      if (
                        await mutate({
                          action: "run",
                          id: routine.id,
                          version: routine.planVersion,
                          requestId,
                        })
                      ) {
                        setMessage(t("已受理。工作站忙时等待排队，可在历史中打开任务。"))
                        sessionStorage.removeItem(key)
                      }
                    } catch (error) {
                      setError(
                        t(
                          "请求键存储失败，请先核对运行历史：{0}",
                          error instanceof Error ? error.message : String(error)
                        )
                      )
                    }
                  }}
                >
                  {t("立即运行 {0}", routine.name)}
                </Button>
              )}
              <Button
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={async () => {
                  if (
                    window.confirm(
                      t("删除计划“{0}”？已经受理的任务和历史会保留。", routine.name)
                    )
                  )
                    await mutate({
                      action: "delete",
                      id: routine.id,
                      version: routine.planVersion,
                    })
                }}
              >
                {t("删除 {0}", routine.name)}
              </Button>
            </div>
          </article>
        ))}
      </section>
      <section aria-label={t("运行历史")} className="card space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold">{t("最近 50 次运行")}</h2>
          <Button
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={async () => {
              setBusy(true)
              setError("")
              try {
                const response = await fetch("/api/routines")
                const result = await response.json()
                if (!response.ok) throw new Error(translateMessage(result.error))
                setData(result)
              } catch (error) {
                setError(error instanceof Error ? error.message : String(error))
              } finally {
                setBusy(false)
              }
            }}
          >
            {t("刷新状态")}
          </Button>
        </div>
        {data.runs.length === 0 && (
          <p className="text-sm text-muted-foreground">
            {t("还没有运行过。到时间后，每次运行都会出现在这里。")}
          </p>
        )}
        {data.runs.map((run) => (
          <article key={run.id} className="tile space-y-2 p-3.5 text-sm">
            <div className="flex flex-wrap justify-between gap-2">
              <p>
                {run.name} · v{run.plan_version ?? t("旧版")} ·{" "}
                {run.followup_id ? (
                  <Link
                    href={"/library?entry=" + encodeURIComponent(run.followup_id)}
                    className="underline"
                  >
                    {t("到期自动跟进")}
                  </Link>
                ) : run.trigger === "manual" ? (
                  t("手动")
                ) : run.trigger === "event" ? (
                  t("外部事件")
                ) : (
                  t("定时")
                )}
              </p>
              <p>
                {t(
                  statusLabels[run.task_status ?? run.status] ??
                    run.task_status ??
                    run.status
                )}
              </p>
            </div>
            <p className="text-muted-foreground">
              {date(run.due_at ?? run.started_at, run.time_zone ?? data.ownerTimeZone)} ·{" "}
              {run.time_zone ?? data.ownerTimeZone}
            </p>
            {run.range && (
              <p>{t("固定日期：{0} 至 {1}", run.range.from, run.range.to)}</p>
            )}
            {run.detail && (
              <p className="break-words text-muted-foreground">{run.detail}</p>
            )}
            {run.comparison && <ReportComparison result={run.comparison} />}
            {run.task_id && (
              <Link
                href={`/tasks?task=${encodeURIComponent(run.task_id)}`}
                className="underline underline-offset-4"
              >
                {t("打开任务")}
              </Link>
            )}
          </article>
        ))}
      </section>
    </PageLayout>
  )
}

function FollowupStatus({
  data,
  plan,
  trigger,
}: {
  data: Overview
  plan: Overview["routines"][number]
  trigger: Extract<RoutinePlan["eventTrigger"], { kind: "followup_due" }>
}) {
  const t = useT()
  const entry = data.followups.find((f) => f.id === trigger.entryId)
  if (!entry) return <p>{t("跟进已结束或未设日期，计划不触发。")}</p>
  return (
    <p className="[overflow-wrap:anywhere]">
      <Link className="underline" href={"/library?entry=" + encodeURIComponent(entry.id)}>
        {entry.title}
      </Link>
      {" · "}
      {entry.due} {trigger.time}
      {" · "}
      {plan.enabled && plan.followupCondition !== entry.condition
        ? t("完成条件已变，请检查后重新保存计划。")
        : t("跟进到期仍未完成")}
    </p>
  )
}
