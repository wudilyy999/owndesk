"use client"
// Long-running objectives: create one, watch its rounds, pause, resume, stop, change limits.
import { PageLayout } from "@/components/page-header"
import { useState } from "react"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { ScheduleFields } from "@/components/schedule-fields"
import type { ObjectiveSchedule } from "@/db/schema"
import { describeObjectiveSchedule } from "@/lib/schedule"
import type { ObjectiveOverview } from "@/lib/objectives"
import { translateMessage, useLocale, useT } from "@/lib/i18n/client"

type Agent = { id: string; name: string }
type Item = ObjectiveOverview[number]
type Data = { objectives: Item[]; agents: Agent[] }

const selectClass = "field h-9 px-2"
const area = "field min-h-20 py-2"
export const objectiveStatusLabels: Record<string, string> = {
  active: "进行中",
  paused: "已暂停",
  achieved: "已达成",
  budget_limited: "到上限停下",
  stopped: "已停止",
}
const verdictLabels: Record<string, string> = {
  progress: "有进展",
  achieved: "达成",
  steps: "步数用完",
  cost: "花费额度用完",
  failed: "没做成",
  cancelled: "被停掉",
}

type Limits = {
  roundMaxSteps: string
  maxCostUsd: string
  maxSteps: string
  maxRounds: string
  deadline: string
}
const emptyLimits: Limits = {
  roundMaxSteps: "",
  maxCostUsd: "",
  maxSteps: "",
  maxRounds: "",
  deadline: "",
}

function budgetFrom(limits: Limits) {
  const int = (value: string) => (value.trim() ? Number(value) : undefined)
  return {
    roundMaxSteps: int(limits.roundMaxSteps),
    maxCostMicros: limits.maxCostUsd.trim()
      ? Math.round(Number(limits.maxCostUsd) * 1_000_000)
      : undefined,
    maxSteps: int(limits.maxSteps),
    maxRounds: int(limits.maxRounds),
    deadlineAt: limits.deadline ? new Date(limits.deadline).toISOString() : undefined,
  }
}

function limitsFrom(item: Item): Limits {
  const budget = item.budget
  return {
    roundMaxSteps: budget.roundMaxSteps === undefined ? "" : String(budget.roundMaxSteps),
    maxCostUsd:
      budget.maxCostMicros === undefined ? "" : String(budget.maxCostMicros / 1_000_000),
    maxSteps: budget.maxSteps === undefined ? "" : String(budget.maxSteps),
    maxRounds: budget.maxRounds === undefined ? "" : String(budget.maxRounds),
    deadline: budget.deadlineAt
      ? new Date(
          new Date(budget.deadlineAt).getTime() - new Date().getTimezoneOffset() * 60_000
        )
          .toISOString()
          .slice(0, 16)
      : "",
  }
}

function LimitFields({
  value,
  onChange,
  label,
}: {
  value: Limits
  onChange: (value: Limits) => void
  label: string
}) {
  const t = useT()

  const field = (key: keyof Limits, text: string, type = "number") => (
    <label className="space-y-1 text-sm">
      <span className="text-muted-foreground">{text}</span>
      <Input
        aria-label={`${label}${text}`}
        type={type}
        min={type === "number" ? 0 : undefined}
        step={key === "maxCostUsd" ? "0.01" : undefined}
        value={value[key]}
        placeholder={type === "number" ? t("不限") : undefined}
        onChange={(event) => onChange({ ...value, [key]: event.target.value })}
      />
    </label>
  )
  return (
    <div className="grid gap-3 sm:grid-cols-5">
      {field("roundMaxSteps", t("每轮步数"))}
      {field("maxCostUsd", t("花费上限（美元）"))}
      {field("maxSteps", t("总步数上限"))}
      {field("maxRounds", t("轮数上限"))}
      {field("deadline", t("截止时间"), "datetime-local")}
    </div>
  )
}

export function Objectives({ initial }: { initial: Data }) {
  const t = useT()
  const locale = useLocale()

  const [data, setData] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [creating, setCreating] = useState(initial.objectives.length === 0)
  const [error, setError] = useState("")
  const [agentId, setAgentId] = useState(initial.agents[0]?.id ?? "")
  const [title, setTitle] = useState("")
  const [objective, setObjective] = useState("")
  const [doneCriteria, setDoneCriteria] = useState("")
  const [schedulePlan, setSchedulePlan] = useState<ObjectiveSchedule | null>(null)
  const [csvPath, setCsvPath] = useState("")
  const [csvColumns, setCsvColumns] = useState("")
  const [csvRows, setCsvRows] = useState("1")
  const [review, setReview] = useState(false)
  const [limits, setLimits] = useState<Limits>(emptyLimits)
  const [editing, setEditing] = useState<{ id: string; limits: Limits } | null>(null)

  async function call(url: string, method: string, body: unknown) {
    setBusy(true)
    setError("")
    try {
      const response = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      })
      const result = await response.json()
      if (!response.ok) throw new Error(translateMessage(result.error))
      const fresh = await fetch("/api/objectives")
      if (fresh.ok) setData(await fresh.json())
      return true
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error))
      return false
    } finally {
      setBusy(false)
    }
  }

  const date = (value: string | Date | null) =>
    value ? new Date(value).toLocaleString(locale, { hour12: false }) : ""
  return (
    <PageLayout
      title={t("长期目标")}
      description={t(
        "需要好几天才能做完的事。助手按轮推进，每轮汇报进度，达到完成标准或你设的上限就停。"
      )}
    >
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <section aria-label={t("目标列表")} className="space-y-4">
        {data.objectives.length === 0 && (
          <p className="text-sm text-muted-foreground">
            {t("还没有长期目标。在下面新建一个。")}
          </p>
        )}
        {data.objectives.map((item) => {
          const open = item.status !== "achieved" && item.status !== "stopped"
          const agent = data.agents.find((agent) => agent.id === item.agentId)
          return (
            <article
              key={item.id}
              id={"objective-" + item.id}
              aria-label={t("目标 {0}", item.title)}
              className="card space-y-3"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="font-semibold">{item.title}</h2>
                <span
                  data-testid="objective-status"
                  className="rounded-full bg-elevated px-2.5 py-0.5 text-xs font-medium text-muted-foreground ring-1 ring-edge"
                >
                  {t(objectiveStatusLabels[item.status] ?? item.status)}
                  {item.statusReason ? t("：{0}", t(item.statusReason)) : ""}
                </span>
              </div>
              <p className="text-sm whitespace-pre-wrap text-muted-foreground">
                {item.objective}
              </p>
              <p className="text-xs text-muted-foreground">
                {describeObjectiveSchedule(item.schedulePlan, t)}
                {item.status === "active" && item.nextRoundAt && item.schedulePlan
                  ? t(
                      " · 下一轮 {0}",
                      new Date(item.nextRoundAt).toLocaleString(locale, {
                        timeZone: item.schedulePlan.timeZone,
                        hour12: false,
                      })
                    )
                  : ""}
              </p>
              <p className="text-xs text-muted-foreground">
                {t(
                  "{0} · 已做 {1} 轮 · {2} 步 · 花费 ${3}{4}{5}{6}{7}{8}",
                  agent?.name ?? t("助手"),
                  item.usage.rounds,
                  item.usage.steps,
                  (item.usage.costMicros / 1_000_000).toFixed(4),
                  item.usage.unknownCost
                    ? t("（{0} 次价格未知）", item.usage.unknownCost)
                    : "",
                  item.budget.maxRounds
                    ? t(" · 轮数上限 {0}", item.budget.maxRounds)
                    : "",
                  item.budget.maxSteps ? t(" · 步数上限 {0}", item.budget.maxSteps) : "",
                  item.budget.maxCostMicros
                    ? t(
                        " · 花费上限 ${0}",
                        (item.budget.maxCostMicros / 1_000_000).toFixed(2)
                      )
                    : "",
                  item.budget.deadlineAt
                    ? t(" · 截止 {0}", date(item.budget.deadlineAt))
                    : ""
                )}
              </p>
              {open && (
                <div className="flex flex-wrap gap-2">
                  {item.status === "active" ? (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() =>
                        call(`/api/objectives/${item.id}`, "PATCH", { action: "pause" })
                      }
                    >
                      {t("暂停")}
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() =>
                        call(`/api/objectives/${item.id}`, "PATCH", { action: "resume" })
                      }
                    >
                      {t("继续")}
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() =>
                      setEditing(
                        editing?.id === item.id
                          ? null
                          : { id: item.id, limits: limitsFrom(item) }
                      )
                    }
                  >
                    {t("调整上限")}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() => {
                      if (window.confirm(t("停止后不能再继续，确定停止？")))
                        void call(`/api/objectives/${item.id}`, "PATCH", {
                          action: "stop",
                        })
                    }}
                  >
                    {t("停止")}
                  </Button>
                </div>
              )}
              {editing?.id === item.id && (
                <form
                  aria-label={t("调整上限")}
                  className="space-y-3"
                  onSubmit={async (event) => {
                    event.preventDefault()
                    if (
                      await call(`/api/objectives/${item.id}`, "PATCH", {
                        budget: budgetFrom(editing.limits),
                      })
                    )
                      setEditing(null)
                  }}
                >
                  <LimitFields
                    value={editing.limits}
                    onChange={(limits) => setEditing({ id: item.id, limits })}
                    label={t("调整")}
                  />
                  <Button size="sm" type="submit" disabled={busy}>
                    {t("保存上限")}
                  </Button>
                </form>
              )}
              {item.rounds.length > 0 && (
                <ol className="space-y-2 text-sm">
                  {item.rounds.map((round) => (
                    <li key={round.roundNo} className="panel px-3.5 py-2.5">
                      <span className="font-medium">{t("第 {0} 轮", round.roundNo)}</span>{" "}
                      ·{" "}
                      {round.verdict
                        ? t(verdictLabels[round.verdict])
                        : round.taskStatus
                          ? t("进行中")
                          : t("准备中")}{" "}
                      · {date(round.startedAt)}
                      {round.scheduledFor && item.schedulePlan
                        ? t(
                            " · 计划 {0} ({1})",
                            new Date(round.scheduledFor).toLocaleString(locale, {
                              timeZone: item.schedulePlan.timeZone,
                              hour12: false,
                            }),
                            item.schedulePlan.timeZone
                          )
                        : ""}
                      {round.taskId && (
                        <>
                          {" "}
                          ·{" "}
                          <Link
                            className="underline underline-offset-4"
                            href={`/?task=${encodeURIComponent(round.taskId)}`}
                          >
                            {t("查看任务")}
                          </Link>
                        </>
                      )}
                      {round.summary && (
                        <p className="mt-1 whitespace-pre-wrap text-muted-foreground">
                          {round.summary}
                        </p>
                      )}
                    </li>
                  ))}
                </ol>
              )}
            </article>
          )
        })}
      </section>
      <section className="card space-y-4" aria-label={t("新建长期目标")}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-semibold">{t("新目标")}</h2>
            <p className="text-sm text-muted-foreground">
              {t("写下要达成什么，助手会一轮一轮推进。")}
            </p>
          </div>
          {!creating && (
            <Button type="button" onClick={() => setCreating(true)}>
              {t("新建目标")}
            </Button>
          )}
        </div>
        {creating && (
          <form
            id="new-objective"
            aria-label={t("新目标")}
            className="space-y-4 pt-2"
            onSubmit={async (event) => {
              event.preventDefault()
              const ok = await call("/api/objectives", "POST", {
                agentId,
                title,
                objective,
                doneCriteria,
                completionContract: {
                  requireHumanReview: review,
                  ...(csvPath.trim()
                    ? {
                        artifact: {
                          path: csvPath.trim(),
                          requiredColumns: csvColumns
                            .split(/[,，]/)
                            .map((column) => column.trim())
                            .filter(Boolean),
                          minRows: Number(csvRows || 1),
                        },
                      }
                    : {}),
                },
                schedulePlan: schedulePlan ?? undefined,
                budget: budgetFrom(limits),
              })
              if (ok) {
                setSchedulePlan(null)
                setTitle("")
                setObjective("")
                setDoneCriteria("")
                setCsvPath("")
                setCsvColumns("")
                setReview(false)
                setLimits(emptyLimits)
              }
            }}
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1 text-sm">
                <span className="text-muted-foreground">{t("交给谁")}</span>
                <select
                  aria-label={t("执行助手")}
                  className={selectClass}
                  value={agentId}
                  onChange={(event) => setAgentId(event.target.value)}
                >
                  {data.agents.map((agent) => (
                    <option key={agent.id} value={agent.id}>
                      {agent.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1 text-sm">
                <span className="text-muted-foreground">{t("名字")}</span>
                <Input
                  aria-label={t("目标名字")}
                  maxLength={60}
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                />
              </label>
            </div>
            <label className="block space-y-1 text-sm">
              <span className="text-muted-foreground">{t("要达成什么")}</span>
              <textarea
                aria-label={t("目标内容")}
                className={area}
                maxLength={4000}
                value={objective}
                onChange={(event) => setObjective(event.target.value)}
              />
            </label>
            <label className="block space-y-1 text-sm">
              <span className="text-muted-foreground">{t("怎样算完成（可不填）")}</span>
              <textarea
                aria-label={t("完成标准")}
                className={area}
                maxLength={2000}
                value={doneCriteria}
                onChange={(event) => setDoneCriteria(event.target.value)}
              />
            </label>
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="space-y-1 text-sm">
                <span className="text-muted-foreground">
                  {t("要交的 CSV 路径（可不填）")}
                </span>
                <Input
                  aria-label={t("CSV 路径")}
                  placeholder="/home/agent/result.csv"
                  value={csvPath}
                  onChange={(event) => setCsvPath(event.target.value)}
                />
              </label>
              <label className="space-y-1 text-sm">
                <span className="text-muted-foreground">
                  {t("必须有的列（逗号分隔）")}
                </span>
                <Input
                  aria-label={t("CSV 列")}
                  value={csvColumns}
                  onChange={(event) => setCsvColumns(event.target.value)}
                />
              </label>
              <label className="space-y-1 text-sm">
                <span className="text-muted-foreground">{t("至少几行")}</span>
                <Input
                  aria-label={t("CSV 行数")}
                  type="number"
                  min={0}
                  value={csvRows}
                  onChange={(event) => setCsvRows(event.target.value)}
                />
              </label>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={review}
                onChange={(event) => setReview(event.target.checked)}
              />
              {t("完成时需要我确认")}
            </label>
            <label className="block space-y-1 text-sm">
              {t("推进方式")}
              <select
                className={selectClass}
                value={schedulePlan ? "plan" : "continuous"}
                onChange={(e) =>
                  setSchedulePlan(
                    e.target.value === "plan"
                      ? {
                          schedule: { kind: "daily", time: "09:00" },
                          timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
                          missedRunPolicy: "latest",
                        }
                      : null
                  )
                }
              >
                <option value="continuous">{t("连续推进")}</option>
                <option value="plan">{t("按计划推进")}</option>
              </select>
            </label>
            {schedulePlan && (
              <div className="grid gap-4 sm:grid-cols-3">
                <ScheduleFields
                  draft={schedulePlan}
                  set={(key, value) => setSchedulePlan({ ...schedulePlan, [key]: value })}
                />
              </div>
            )}
            <LimitFields value={limits} onChange={setLimits} label={t("新目标")} />
            <Button
              type="submit"
              disabled={busy || !agentId || !title.trim() || !objective.trim()}
            >
              {t("开始")}
            </Button>
          </form>
        )}
      </section>
    </PageLayout>
  )
}
