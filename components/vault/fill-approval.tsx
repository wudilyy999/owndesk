"use client"
import { Button } from "@/components/ui/button"
import type { PendingRequest } from "@/components/task-request"
import type { VaultGrant } from "@/lib/vault-schema"
import { useT } from "@/lib/i18n/client"

export const VAULT_FIELD_LABELS: Record<VaultGrant["fields"][number]["field"], string> = {
  username: "用户名",
  password: "密码",
  code: "验证码",
  name: "姓名",
  email: "邮箱",
  phone: "电话",
  address: "完整地址",
  address_line1: "地址第一行",
  address_line2: "地址第二行",
  city: "城市",
  state: "省/州",
  postcode: "邮编",
  country: "国家/地区",
  number: "卡号",
  expiry: "有效期",
  expiry_month: "有效期月份",
  expiry_year: "有效期年份",
  expiry_year_short: "有效期年份（两位）",
  id: "UPI ID",
}
export function VaultFillApproval({
  request,
  busy,
  onRespond,
}: {
  request: PendingRequest
  busy: boolean
  onRespond: (decision: string, response: Record<string, unknown>) => void
}) {
  const t = useT()

  const grant = request.payload as VaultGrant
  const waiting = request.status === "decided"
  return (
    <section
      aria-label={t("待处理请求")}
      className="mt-5 space-y-4 rounded-lg border border-amber-500/35 p-4 text-sm"
    >
      <h4 className="font-medium">{t("授权一次凭据填写")}</h4>
      <dl className="space-y-2 break-words">
        <div>
          <dt className="text-xs text-muted-foreground">{t("目标站点")}</dt>
          <dd className="mt-1 font-medium break-all">{grant.origin}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">{t("使用条目")}</dt>
          <dd className="mt-1">
            {t("{0} · {1} · 版本 {2}", grant.label, grant.hint, grant.revision)}
          </dd>
        </div>
      </dl>
      {grant.payment && (
        <p className="rounded border p-3 leading-6">
          {t(
            "支付准备：{0} / {1}。网页原文：{2} / {3}。本次仅填入所列字段，不提交付款。",
            grant.payment.merchant,
            grant.payment.amount,
            grant.payment.evidence.merchant.text,
            grant.payment.evidence.amount.text
          )}
        </p>
      )}
      <ul aria-label={t("本次填写字段")} className="space-y-2 rounded border p-3">
        {grant.fields.map((binding) => (
          <li key={binding.field}>
            <strong>
              {binding.field === "name" && grant.kind === "card"
                ? t("持卡人")
                : t(VAULT_FIELD_LABELS[binding.field])}
            </strong>
            {t("：填写到 {0}", binding.descriptor.name || binding.ref)}
          </li>
        ))}
      </ul>
      <p className="text-xs leading-5 text-muted-foreground">
        {t("只对这一页这一次有效，五分钟内有效，截止 ")}
        <time dateTime={grant.expiresAt}>
          {grant.expiresAt.replace("T", " ").slice(0, 19)} UTC
        </time>
        。
      </p>
      <p className="text-xs leading-5 text-muted-foreground">
        {t("助手只会填写，不会替你点提交或付款。")}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          disabled={busy || waiting}
          onClick={() => onRespond("approve", {})}
        >
          {waiting ? t("正在处理填写决定…") : t("同意本次填写")}
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={busy || waiting}
          onClick={() => onRespond("decline", {})}
        >
          {t("不填写，重新考虑")}
        </Button>
        <Button
          type="button"
          variant="ghost"
          disabled={busy || waiting}
          onClick={() => onRespond("cancel", {})}
        >
          {t("取消这项任务")}
        </Button>
      </div>
    </section>
  )
}
