"use client"
import { useState } from "react"
import { Button } from "@/components/ui/button"
import type { PendingRequest } from "@/components/task-request"
import type { PaymentSubmitGrant, PaymentResultReceipt } from "@/lib/payment-schema"
import { translateMessage, useT } from "@/lib/i18n/client"

export function PaymentSubmitApproval({
  request,
  busy,
  onRespond,
}: {
  request: PendingRequest
  busy: boolean
  onRespond: (decision: string, response: Record<string, unknown>) => void
}) {
  const t = useT()

  const grant = request.payload as PaymentSubmitGrant
  const [sending, setSending] = useState(false)
  const [error, setError] = useState("")
  const waiting = request.status === "decided"
  async function approve() {
    setSending(true)
    setError("")
    try {
      const response = await fetch(`/api/task-requests/${request.id}/payment-submit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ payloadVersion: request.payloadVersion }),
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
      <h4 className="font-medium">{t("确认一次付款提交")}</h4>
      <p className="text-base font-medium break-words">
        {grant.merchant} / {grant.amount}
      </p>
      <dl className="space-y-2 break-words">
        <div>
          <dt className="text-xs text-muted-foreground">{t("站点")}</dt>
          <dd className="break-all">{grant.origin}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">{t("准备的支付资料")}</dt>
          <dd>
            {grant.method.label} · {grant.method.hint}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">{t("将点击的网页按钮")}</dt>
          <dd className="font-medium">{grant.target.label}</dd>
        </div>
        {grant.target.formAction && (
          <div>
            <dt className="text-xs text-muted-foreground">{t("表单目标")}</dt>
            <dd className="break-all">
              {grant.target.formMethod.toUpperCase()} {grant.target.formAction}
            </dd>
          </div>
        )}
        <div>
          <dt className="text-xs text-muted-foreground">{t("页面上显示的")}</dt>
          <dd>
            {grant.evidence.merchant.text} / {grant.evidence.amount.text}
          </dd>
        </div>
      </dl>
      <p className="leading-6">
        {t(
          "确认后助手会点一次付款按钮，可能真的扣款。如果没看到结果，请先查账单，助手不会再点第二次。"
        )}
      </p>
      <p className="text-xs leading-5 text-muted-foreground">
        {t("有效至 ")}
        <time dateTime={grant.expiresAt}>
          {grant.expiresAt.replace("T", " ").slice(0, 19)} UTC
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
          disabled={busy || sending || waiting}
          onClick={() => void approve()}
        >
          {waiting ? t("正在处理提交决定…") : t("确认，点击一次付款按钮")}
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={busy || sending || waiting}
          onClick={() => onRespond("decline", {})}
        >
          {t("不提交，重新考虑")}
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

export function PaymentResultEvidence({ result }: { result: PaymentResultReceipt }) {
  const t = useT()

  return (
    <section
      aria-label={t("付款结果")}
      className="my-5 space-y-2 rounded border p-4 text-sm break-words"
    >
      <h4 className="font-medium">{t("付款页面显示的结果")}</h4>
      <p>
        {result.evidence.merchant.text} / {result.evidence.amount.text}
      </p>
      <p>{t("网页状态：{0}", result.evidence.status.text)}</p>
      <p>{t("订单号：{0}", result.evidence.receipt.text)}</p>
      <p className="text-xs break-all text-muted-foreground">
        {t("来源站点：{0}", result.origin)}
      </p>
      <p className="text-xs leading-5 text-muted-foreground">
        {t("以上是付款页面上的文字，最终以银行账单为准。")}
      </p>
    </section>
  )
}
