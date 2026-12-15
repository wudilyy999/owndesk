"use client"
// List/add/remove flow adapted from the pinned MIT upstream components/settings/vault-panel.tsx (MIT).
import { useEffect, useState } from "react"
import { LockIcon, PlusIcon, Trash2Icon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { VaultForm, VAULT_FORMS } from "@/components/vault/vault-form"
import type { VaultItemView, VaultKind } from "@/lib/vault-schema"
import { translateMessage, useT } from "@/lib/i18n/client"

const addable: VaultKind[] = ["login", "identity", "card", "upi"]
export function VaultPanel({ paymentsOnly = false }: { paymentsOnly?: boolean } = {}) {
  const t = useT()

  const [items, setItems] = useState<VaultItemView[] | null>(null)
  const [form, setForm] = useState<{
    kind: VaultKind
    id: string
    item?: VaultItemView
  } | null>(null)
  const [error, setError] = useState("")
  const [message, setMessage] = useState("")
  const [confirm, setConfirm] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    void (async () => {
      const response = await fetch("/api/vault")
      const data = await response.json()
      if (!response.ok) throw new Error(translateMessage(data.error))
      setItems(
        paymentsOnly
          ? data.filter(
              (item: VaultItemView) => item.kind === "card" || item.kind === "upi"
            )
          : data
      )
    })().catch((cause) =>
      setError(cause instanceof Error ? cause.message : String(cause))
    )
  }, [paymentsOnly])
  return (
    <section aria-label={t("凭据保险箱")} className="card space-y-4">
      <h2 className="flex items-center gap-2 text-[17px] font-semibold">
        <LockIcon className="size-4" />
        {t(paymentsOnly ? "付款方式" : "账号与付款")}
      </h2>
      <p className="text-sm leading-6 text-muted-foreground">
        {t(
          paymentsOnly
            ? "沿用保险箱里按网站授权的银行卡和 UPI。移除后，助手无法再用该条目付款。"
            : "保存常用网站账号、身份信息和银行卡，助手登录或付款时可以直接填写。卡片不保存安全码。"
        )}
      </p>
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
      <div className="flex flex-wrap gap-2">
        {addable
          .filter((k) => !paymentsOnly || k === "card" || k === "upi")
          .map((kind) => (
            <Button
              type="button"
              key={kind}
              size="sm"
              variant="outline"
              onClick={() => {
                setError("")
                setMessage("")
                setForm({ kind, id: crypto.randomUUID() })
              }}
            >
              <PlusIcon className="size-3.5" />
              {t("添加{0}", t(VAULT_FORMS[kind].title))}
            </Button>
          ))}
      </div>
      {items === null ? (
        <p className="text-sm text-muted-foreground">{t("正在读取条目…")}</p>
      ) : items.length === 0 ? (
        <p className="rounded border border-dashed p-4 text-sm text-muted-foreground">
          {t("还没有保存凭据。先添加一个网站账号，或在任务请求时提供临时资料。")}
        </p>
      ) : (
        <ul className="divide-y rounded-lg border">
          {items.map((item) => (
            <li key={item.id} className="flex flex-wrap items-center gap-2 p-3">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium break-words">{item.label}</p>
                <p className="text-xs break-all text-muted-foreground">{item.hint}</p>
                <p className="mt-1 text-xs break-all text-muted-foreground">
                  {item.origin ?? t("目标站点待确认，不能自动使用")}
                </p>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setError("")
                  setMessage("")
                  setForm({ kind: item.kind, id: item.id, item })
                }}
              >
                {t("替换{0}", item.label)}
              </Button>
              {confirm === item.id ? (
                <>
                  <span className="text-xs">{t("确定删除？")}</span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={async () => {
                      setBusy(true)
                      setError("")
                      try {
                        const response = await fetch("/api/vault", {
                          method: "DELETE",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({ id: item.id, revision: item.revision }),
                        })
                        const data = await response.json()
                        if (!response.ok) throw new Error(translateMessage(data.error))
                        setItems((previous) =>
                          previous!.filter((row) => row.id !== item.id)
                        )
                        setConfirm(null)
                        setMessage(t("凭据已删除，新的使用将被拒绝。"))
                      } catch (cause) {
                        setError(cause instanceof Error ? cause.message : String(cause))
                      } finally {
                        setBusy(false)
                      }
                    }}
                  >
                    {t("确认删除")}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => setConfirm(null)}
                  >
                    {t("保留")}
                  </Button>
                </>
              ) : (
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  aria-label={t("删除凭据：{0}", item.label)}
                  onClick={() => setConfirm(item.id)}
                >
                  <Trash2Icon className="size-4" />
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {form && (
        <div className="panel space-y-4 p-4">
          <h3 className="text-sm font-medium">
            {form.item
              ? t("重新输入全部资料以替换条目；旧授权会失效")
              : t("添加{0}", t(VAULT_FORMS[form.kind].title))}
          </h3>
          <VaultForm
            key={`${form.id}:${form.item?.revision ?? 0}`}
            kind={form.kind}
            defaults={{ origin: form.item?.origin ?? "" }}
            initialLabel={form.item?.label}
            onCancel={() => setForm(null)}
            onSubmit={async (data, options) => {
              const { origin, ...fields } = data
              try {
                const response = await fetch("/api/vault", {
                  method: form.item ? "PATCH" : "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    id: form.id,
                    kind: form.kind,
                    origin,
                    label: options.label ?? "",
                    fields,
                    ...(form.item ? { revision: form.item.revision } : {}),
                  }),
                })
                const result = await response.json()
                if (!response.ok) return result.error
                setItems((previous) => [
                  result,
                  ...(previous ?? []).filter((row) => row.id !== result.id),
                ])
                setForm(null)
                setMessage(t("凭据已保存。"))
                return null
              } catch (cause) {
                return cause instanceof Error ? cause.message : String(cause)
              }
            }}
          />
        </div>
      )}
    </section>
  )
}
