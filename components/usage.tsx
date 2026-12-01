"use client"
// BudgetCard/price controls adapted from the pinned MIT upstream components/usage/spend-controls.tsx (MIT).
import { PageLayout } from "@/components/page-header"
import { useState } from "react"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { formatUsd, PRICES_AS_OF } from "@/lib/providers/pricing"
import type { usageOverview } from "@/lib/spend"
import { translateMessage, useLocale, useT } from "@/lib/i18n/client"

type Overview = Awaited<ReturnType<typeof usageOverview>>
const dollars = (micros: string | number) => formatUsd(Number(micros) / 1000000)
export function Usage({ initial }: { initial: Overview }) {
  const t = useT()
  const locale = useLocale()

  const [data, setData] = useState(initial)
  const [budget, setBudget] = useState(
    initial.month.budgetMicros === null
      ? ""
      : String(initial.month.budgetMicros / 1000000)
  )
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [message, setMessage] = useState("")
  const [model, setModel] = useState(""),
    [input, setInput] = useState(""),
    [output, setOutput] = useState(""),
    [cached, setCached] = useState("")
  async function save(body: Record<string, unknown>) {
    setBusy(true)
    setError("")
    setMessage("")
    try {
      const response = await fetch("/api/usage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      })
      const result = await response.json()
      if (!response.ok) throw new Error(translateMessage(result.error))
      setData(result)
      setMessage(t("已保存"))
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error))
    } finally {
      setBusy(false)
    }
  }
  const used = Number(data.month.knownCostMicros),
    limit = data.month.budgetMicros
  return (
    <PageLayout
      title={t("用量与预算")}
      description={t("查看模型花费，设置每月预算。预算用完后助手会暂停新的工作。")}
    >
      {error && (
        <p role="alert" aria-label={t("用量错误")} className="text-sm text-destructive">
          {error}
        </p>
      )}
      {message && (
        <p role="status" className="text-sm">
          {message}
        </p>
      )}
      <section aria-label={t("本月用量")} className="card space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-semibold">
            {data.month.month} · {data.month.timeZone}
          </h2>
          <p className="font-mono text-sm tabular-nums">
            {t("已知费用 {0}", dollars(used))}
            {limit !== null && ` / ${dollars(limit)}`}
          </p>
        </div>
        {limit !== null && (
          <div
            role="progressbar"
            aria-label={t("月预算使用比例")}
            aria-valuemin={0}
            aria-valuemax={Math.max(1, limit)}
            aria-valuenow={Math.min(Math.max(1, limit), used)}
            className="h-2 w-full overflow-hidden rounded-full bg-border"
          >
            <div
              className={`h-full ${used >= limit || data.month.unknown ? "bg-destructive" : "bg-rigel"}`}
              style={{ width: `${Math.min(1, used / Math.max(1, limit)) * 100}%` }}
            />
          </div>
        )}
        {limit !== null && (used >= limit || data.month.unknown > 0) && (
          <p className="text-sm text-destructive">
            {t("新的付费请求已暂停，请调整预算或核对未知费用。")}
          </p>
        )}
        <p className="text-sm">
          {t(
            "{0} 次请求 · {1} 次付费请求在途 · {2} 次费用待核对",
            data.month.attempts,
            data.month.pendingPaid,
            data.month.unknown
          )}
        </p>
        <form
          onSubmit={(event) => {
            event.preventDefault()
            void save({ action: "budget", value: budget })
          }}
          className="flex flex-wrap items-end gap-3"
        >
          <label className="min-w-40 flex-1 space-y-2 text-sm">
            {t("每月预算（美元；0 暂停付费）")}
            <Input
              aria-label={t("每月预算")}
              inputMode="decimal"
              value={budget}
              onChange={(event) => setBudget(event.target.value)}
              placeholder={t("留空不设本地上限")}
            />
          </label>
          <Button type="submit" disabled={busy}>
            {t("保存月预算")}
          </Button>
        </form>
        <p className="text-xs leading-5 text-muted-foreground">
          {t(
            "这里的费用是估算，实际以服务商账单为准。用到上限后，助手会暂停需要花钱的工作，下个月自动恢复。价格参考 {0}",
            PRICES_AS_OF
          )}
          。
        </p>
      </section>
      <section className="card space-y-4">
        <h2 className="text-[17px] font-semibold">{t("自定义模型单价")}</h2>
        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault()
            void save({
              action: "price",
              model,
              rate: {
                input: Number(input),
                output: Number(output),
                ...(cached === "" ? {} : { cached: Number(cached) }),
              },
            })
          }}
        >
          <label className="block space-y-2 text-sm">
            {t("模型 ID")}
            <Input
              aria-label={t("定价模型 ID")}
              value={model}
              onChange={(event) => setModel(event.target.value)}
              placeholder="custom/your-model"
              required
            />
          </label>
          <div className="grid gap-3 sm:grid-cols-3">
            {[
              [t("输入单价"), input, setInput, true],
              [t("输出单价"), output, setOutput, true],
              [t("缓存输入单价（可选）"), cached, setCached, false],
            ].map(([label, value, update, required]) => (
              <label key={String(label)} className="space-y-2 text-sm">
                {String(label)}
                <Input
                  aria-label={String(label)}
                  type="number"
                  min={0}
                  step="any"
                  required={required === true}
                  value={String(value)}
                  onChange={(event) =>
                    (update as (value: string) => void)(event.target.value)
                  }
                />
              </label>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">
            {t("单位：美元 / 百万 token，只影响以后的花费。")}
          </p>
          <Button type="submit" disabled={busy}>
            {t("保存模型单价")}
          </Button>
        </form>
        {Object.entries(data.prices).map(([spec, rate]) => (
          <div
            key={spec}
            className="flex flex-wrap items-center justify-between gap-2 text-sm"
          >
            <span className="break-all">
              {t("{0} · 输入 ${1} / 输出 ${2}", spec, rate.input, rate.output)}
              {rate.cached !== undefined && t(" / 缓存 ${0}", rate.cached)}
            </span>
            <Button
              type="button"
              variant="ghost"
              disabled={busy}
              onClick={() => void save({ action: "price", model: spec, rate: null })}
            >
              {t("移除 {0} 自定义单价", spec)}
            </Button>
          </div>
        ))}
      </section>
      <section className="card space-y-4">
        <h2 className="text-[17px] font-semibold">{t("本月按模型汇总")}</h2>
        {data.models.length ? (
          data.models.map((row) => (
            <div key={row.model} className="flex flex-wrap justify-between gap-2 text-sm">
              <span className="break-all">{row.model}</span>
              <span>
                {row.attempts}
                {t(" 次 · {0}", dollars(row.costMicros))} · {row.unknown}
                {t(" 次待核对")}
              </span>
            </div>
          ))
        ) : (
          <p className="text-sm text-muted-foreground">{t("本月尚无模型请求。")}</p>
        )}
      </section>
      <section className="card space-y-4">
        <h2 className="text-[17px] font-semibold">{t("请求明细")}</h2>
        {!data.attempts.length && (
          <p className="text-sm text-muted-foreground">{t("还没有请求记录。")}</p>
        )}
        {data.attempts.map((attempt) => (
          <article
            key={attempt.id}
            aria-label={t("请求 {0}", attempt.id)}
            className="tile space-y-2 p-3.5 text-sm"
          >
            <div className="flex flex-wrap justify-between gap-2">
              <Link
                href={`/?task=${encodeURIComponent(attempt.taskId)}`}
                className="break-all underline underline-offset-4"
              >
                {attempt.model}
                {t(" · 尝试 ")}
                {attempt.attemptNo}
              </Link>
              <span>
                {attempt.costMicros !== null
                  ? dollars(attempt.costMicros)
                  : attempt.reconciledCostMicros !== null
                    ? t("{0}（人工核对）", dollars(attempt.reconciledCostMicros))
                    : attempt.status === "pending"
                      ? t("请求在途")
                      : t("费用未知")}
              </span>
            </div>
            <p className="text-xs leading-5 text-muted-foreground">
              {new Date(attempt.startedAt).toLocaleString(locale, {
                timeZone: data.month.timeZone,
              })}{" "}
              ·{" "}
              {attempt.status === "succeeded"
                ? t("已收到回答")
                : attempt.status === "pending"
                  ? t("尚未保存回答")
                  : t("回答/计费结果不确定")}
              {attempt.usage
                ? t(
                    " · 输入 {0} / 输出 {1} / 缓存 {2} / 推理 {3}{4}",
                    attempt.usage.input,
                    attempt.usage.output,
                    attempt.usage.cached,
                    attempt.usage.reasoning,
                    attempt.usage.missing ? t("（用量不完整）") : ""
                  )
                : t(" · token 用量未返回")}
              {attempt.legacy ? t(" · 迁移记录") : ""}
            </p>
            {attempt.reconciliationNote && (
              <p className="text-xs">
                {t("核对说明：")}
                {attempt.reconciliationNote}
              </p>
            )}
            {attempt.costMicros === null && attempt.status !== "pending" && (
              <form
                className="flex flex-wrap items-end gap-2"
                onSubmit={(event) => {
                  event.preventDefault()
                  const form = new FormData(event.currentTarget)
                  void save({
                    action: "reconcile",
                    id: attempt.id,
                    costMicros: Math.round(Number(form.get("amount")) * 1000000),
                    note: String(form.get("note")),
                  })
                }}
              >
                <label className="min-w-32 flex-1 space-y-1 text-xs">
                  {t("实际费用（美元，未收费填 0）")}
                  <Input
                    aria-label={t("核对费用 {0}", attempt.id)}
                    name="amount"
                    type="number"
                    min={0}
                    step="0.000001"
                    required
                    defaultValue={
                      attempt.reconciledCostMicros === null
                        ? ""
                        : String(Number(attempt.reconciledCostMicros) / 1000000)
                    }
                  />
                </label>
                <label className="min-w-40 flex-1 space-y-1 text-xs">
                  {t("账单依据")}
                  <Input
                    aria-label={t("核对说明 {0}", attempt.id)}
                    name="note"
                    required
                    maxLength={1000}
                  />
                </label>
                <Button type="submit" variant="outline" disabled={busy}>
                  {t("保存费用核对 ")}
                  {attempt.id}
                </Button>
              </form>
            )}
          </article>
        ))}
        {data.hasMore && (
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={async () => {
              setBusy(true)
              setError("")
              try {
                const response = await fetch(
                  `/api/usage?before=${data.attempts.at(-1)!.id}`
                )
                const result = await response.json()
                if (!response.ok) throw new Error(translateMessage(result.error))
                setData((previous) => ({
                  ...result,
                  attempts: [...previous.attempts, ...result.attempts],
                }))
              } catch (error) {
                setError(error instanceof Error ? error.message : String(error))
              } finally {
                setBusy(false)
              }
            }}
          >
            {t("加载更早请求")}
          </Button>
        )}
      </section>
    </PageLayout>
  )
}
