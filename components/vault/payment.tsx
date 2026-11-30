"use client"
// Saved-method radio choices and handoff intent adapted from the pinned MIT upstream request-cards.tsx (MIT).
import { useState } from "react"
import { Button } from "@/components/ui/button"
import type { PendingRequest } from "@/components/task-request"
import type { PaymentApproval } from "@/lib/payment-schema"
import { translateMessage, useT } from "@/lib/i18n/client"

export function PaymentRequest({
  request,
  busy,
  onRespond,
}: {
  request: PendingRequest
  busy: boolean
  onRespond: (decision: string, response: Record<string, unknown>) => void
}) {
  const t = useT()

  const payment = request.payload as PaymentApproval
  const [method, setMethod] = useState("")
  const [sending, setSending] = useState(false)
  const [error, setError] = useState("")
  const waiting = request.status === "decided"
  const selected = payment.methods.find((item) => item.id === method)
  async function choose(action: "select" | "takeover") {
    setSending(true)
    setError("")
    try {
      const response = await fetch(`/api/task-requests/${request.id}/payment`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          payloadVersion: request.payloadVersion,
          ...(action === "select"
            ? { itemId: selected!.id, revision: selected!.revision }
            : {}),
        }),
      })
      const result = await response.json()
      if (!response.ok) throw new Error(translateMessage(result.error))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setSending(false)
    }
  }
  return (
    <section
      aria-label={t("待处理请求")}
      className="mt-5 space-y-4 rounded-lg border border-amber-500/35 p-4 text-sm"
    >
      <h4 className="font-medium">{t("选择支付资料或人工处理")}</h4>
      <dl className="space-y-3 break-words">
        <div>
          <dt className="text-xs text-muted-foreground">{t("助手建议（等你确认）")}</dt>
          <dd className="mt-1 text-base font-medium">
            {payment.amount} · {payment.merchant}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">{t("目标站点")}</dt>
          <dd className="mt-1 break-all">{payment.origin}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">{t("网页原文（独立读取）")}</dt>
          <dd className="mt-1">
            {payment.evidence.merchant.text} / {payment.evidence.amount.text}
          </dd>
        </div>
      </dl>
      <p className="leading-6">{payment.reason}</p>
      <fieldset disabled={busy || sending || waiting} className="space-y-2">
        <legend className="mb-2 font-medium">{t("本次可用的保存方式")}</legend>
        {payment.methods.map((item) => (
          <label
            key={item.id}
            className={`flex cursor-pointer flex-wrap items-center gap-2 rounded-md border px-3 py-2 ${method === item.id ? "border-ring bg-background/70" : "hover:bg-background/40"}`}
          >
            <input
              type="radio"
              name={`pay-${request.id}`}
              checked={method === item.id}
              onChange={() => setMethod(item.id)}
              className="accent-current"
            />
            <span>{item.label}</span>
            <span className="font-mono text-xs text-muted-foreground">
              {t("{0} · 版本{1}", item.hint, item.revision)}
            </span>
          </label>
        ))}
        {!payment.methods.length && (
          <p className="text-muted-foreground">
            {t(
              "还没有这个网站能用的付款资料。可以在“设置 → 账号与付款”里添加，或者自己接管完成。"
            )}
          </p>
        )}
      </fieldset>
      <p className="text-xs leading-5 text-muted-foreground">
        {t("选好后助手只会填写这张卡，真正付款前还会再问你一次。")}
      </p>
      <p className="text-xs leading-5 text-muted-foreground">
        {t("金额或页面变了需要重新确认；有效至 ")}
        <time dateTime={payment.expiresAt}>
          {payment.expiresAt.replace("T", " ").slice(0, 19)} UTC
        </time>
        。
      </p>
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          disabled={busy || sending || waiting || !selected}
          onClick={() => void choose("select")}
        >
          {waiting ? t("正在处理选择…") : t("同意使用所选资料")}
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={busy || sending || waiting}
          onClick={() => void choose("takeover")}
        >
          {t("我来处理，接管桌面")}
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={busy || sending || waiting}
          onClick={() => onRespond("decline", {})}
        >
          {t("拒绝本次支付请求")}
        </Button>
        <Button
          type="button"
          variant="ghost"
          disabled={busy || sending || waiting}
          onClick={() => onRespond("cancel", {})}
        >
          {t("取消这项任务")}
        </Button>
      </div>
    </section>
  )
}
