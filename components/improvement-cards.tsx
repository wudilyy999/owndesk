"use client"

// Self-improvement cards in the chat (B1): the proposal (editable checklist, confirm) and the
// lab's report (tests, checklist verdicts, adopt / revise / abandon).
import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import type { CompanionMessage } from "@/db/schema"
import { translateMessage, useLocale, useT } from "@/lib/i18n/client"

async function post(path: string, body: unknown) {
  const response = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
  const result = await response.json().catch(() => ({}))
  if (!response.ok)
    throw new Error(translateMessage(result.error ?? `HTTP ${response.status}`))
  return result
}

type Proposal = {
  title: string
  request: string
  checklist: string[]
  candidateCount?: number
  personalEvaluation?: { priority: "quality" | "cost" | "speed" }
  budget: { maxCostMicros?: number; maxRounds?: number; deadlineAt?: string }
}

export function ImprovementProposalCard({
  message,
  onChanged,
}: {
  message: CompanionMessage
  onChanged: () => void
}) {
  const t = useT()
  const locale = useLocale()

  const meta = (message.metadata ?? {}) as {
    proposal: Proposal
    status: string
    checklist?: string[]
  }
  const [items, setItems] = useState(meta.checklist ?? meta.proposal.checklist)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const pending = meta.status === "pending"
  const [personalEvaluation, setPersonalEvaluation] = useState(
    !!meta.proposal.personalEvaluation
  )
  const [multiple, setMultiple] = useState(!!meta.proposal.candidateCount)
  const [candidateCount, setCandidateCount] = useState(meta.proposal.candidateCount ?? 2)
  const [priority, setPriority] = useState<"quality" | "cost" | "speed">(
    meta.proposal.personalEvaluation?.priority ?? "quality"
  )
  async function act(action: "confirm" | "cancel", autoAdopt = false) {
    setBusy(true)
    setError(null)
    try {
      await post(`/api/companion/improvements/${message.id}`, {
        action,
        ...(action === "confirm"
          ? {
              autoAdopt,
              checklist: items.map((item) => item.trim()).filter(Boolean),
              ...(personalEvaluation || multiple
                ? { personalEvaluation: { priority } }
                : {}),
              ...(multiple ? { candidateCount } : {}),
            }
          : {}),
      })
      onChanged()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusy(false)
    }
  }
  const budget = meta.proposal.budget
  return (
    <div className="space-y-2" data-testid="improvement-proposal">
      <p className="text-xs font-medium text-primary">{t("要我改进自己吗？")}</p>
      <p className="font-medium">{meta.proposal.title}</p>
      <p>{meta.proposal.request}</p>
      <div className="space-y-1">
        <p className="text-xs">{t("改好后我会逐条亲手检查：")}</p>
        {items.map((item, index) =>
          pending ? (
            <div key={index} className="flex gap-1">
              <Textarea
                aria-label={t("验收项 {0}", index + 1)}
                rows={1}
                value={item}
                maxLength={300}
                onChange={(event) =>
                  setItems(
                    items.map((old, i) => (i === index ? event.target.value : old))
                  )
                }
              />
              <Button
                size="sm"
                variant="ghost"
                aria-label={t("删除验收项 {0}", index + 1)}
                onClick={() => setItems(items.filter((_, i) => i !== index))}
                disabled={items.length <= 1}
              >
                ×
              </Button>
            </div>
          ) : (
            <p key={index} className="text-xs">
              ☐ {item}
            </p>
          )
        )}
        {pending && items.length < 12 && (
          <Button size="sm" variant="ghost" onClick={() => setItems([...items, ""])}>
            {t("加一项")}
          </Button>
        )}
      </div>
      <p className="text-xs text-faint">
        {[
          budget.maxCostMicros !== undefined &&
            t("花费上限 ${0}", (budget.maxCostMicros / 1_000_000).toFixed(2)),
          budget.maxRounds !== undefined && t("最多 {0} 轮", budget.maxRounds),
          budget.deadlineAt &&
            t("截止 {0}", new Date(budget.deadlineAt).toLocaleString(locale)),
        ]
          .filter(Boolean)
          .join(" · ") || t("没有上限（每月预算照常生效）")}
      </p>
      {pending && (
        <div className="space-y-2">
          <label className="flex items-center gap-2 text-xs">
            <input
              type="checkbox"
              checked={personalEvaluation}
              onChange={(event) => setPersonalEvaluation(event.target.checked)}
            />
            {t("用合成日常任务比较新旧版本")}
          </label>
          <label className="flex items-center gap-2 text-xs">
            <input
              type="checkbox"
              checked={multiple}
              onChange={(event) => {
                setMultiple(event.target.checked)
                if (event.target.checked) setPersonalEvaluation(true)
              }}
            />
            {t("比较多个独立候选")}
          </label>
          {multiple && (
            <label className="flex items-center gap-2 text-xs">
              {t("候选数量")}
              <input
                type="number"
                min={2}
                max={100000}
                required
                value={candidateCount}
                onChange={(event) => setCandidateCount(Number(event.target.value))}
                className="field w-24 p-1"
              />
            </label>
          )}
          {personalEvaluation && (
            <label className="flex items-center gap-2 text-xs">
              {t("优先比较")}
              <select
                className="rounded border px-2 py-1"
                value={priority}
                onChange={(event) => setPriority(event.target.value as typeof priority)}
              >
                <option value="quality">{t("成果质量")}</option>
                <option value="cost">{t("花费")}</option>
                <option value="speed">{t("耗时")}</option>
              </select>
            </label>
          )}
        </div>
      )}
      {pending ? (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" disabled={busy} onClick={() => act("confirm", true)}>
            {t("开始，通过后自动上线")}
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => act("confirm")}
          >
            {t("开始，上线前问我")}
          </Button>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => act("cancel")}>
            {t("不用了")}
          </Button>
        </div>
      ) : (
        <p className="text-xs text-faint">
          {meta.status === "cancelled" ? (
            t("已取消")
          ) : (
            <a href="/improvements" className="underline underline-offset-4">
              {t("已开始，到自我改进页查看")}
            </a>
          )}
        </p>
      )}
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  )
}

export type ReportStage = {
  name: string
  status: "pass" | "fail" | "skip"
  counts?: { passed: number; total: number }
}
export const stageNames: Record<string, string> = {
  policy: "改动范围",
  build: "能正常启动",
  checks: "原有功能",
  stack: "试运行",
  e2e: "实际操作",
  acceptance: "你的要求",
  personal: "日常任务比较",
}

export function ImprovementReportCard({ message }: { message: CompanionMessage }) {
  const t = useT()

  const meta = (message.metadata ?? {}) as {
    passed?: boolean
    summary?: string
    stages?: ReportStage[]
    acceptance?: { item: string; status: string; note: string }[]
  }
  return (
    <div className="space-y-2" data-testid="improvement-report">
      <p className="text-xs text-faint">
        {meta.passed ? t("改好了，检查全部通过") : t("还没通过，我继续改")}
      </p>
      <p className="font-medium">{message.content}</p>
      {meta.summary && <p>{meta.summary}</p>}
      <ul className="text-xs">
        {meta.stages?.map((stage) => (
          <li key={stage.name}>
            {stage.status === "pass" ? "✅" : stage.status === "skip" ? "➖" : "❌"}{" "}
            {t(stageNames[stage.name] ?? stage.name)}
            {stage.counts ? ` ${stage.counts.passed}/${stage.counts.total}` : ""}
          </li>
        ))}
        {meta.acceptance?.map((item) => (
          <li key={item.item}>
            {item.status === "pass" ? "✅" : "❌"} {item.item}
          </li>
        ))}
      </ul>
      <a href="/improvements" className="text-xs underline underline-offset-4">
        {t("去自我改进页查看并上线")}
      </a>
    </div>
  )
}
