import Link from "next/link"
import { headers } from "next/headers"
import { redirect } from "next/navigation"
import { revalidatePath } from "next/cache"
import { z } from "zod"
import { requireOwner } from "@/lib/auth"
import { HttpError } from "@/lib/errors"
import { wallet, reviewWallet, reviewLabels } from "@/lib/wallet"
import { getT, getLocale } from "@/lib/i18n/server"
import { VaultPanel } from "@/components/vault"
import { PageLayout } from "@/components/page-header"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
async function reconcile(form: FormData) {
  "use server"
  const { userId } = await requireOwner(await headers())
  try {
    await reviewWallet(userId, Object.fromEntries(form))
  } catch (e) {
    if (e instanceof z.ZodError) redirect("/wallet?error=amount")
    if (e instanceof HttpError) redirect("/wallet?error=changed")
    throw e
  }
  revalidatePath("/wallet")
  redirect("/wallet?saved=1#payments")
}
export default async function Wallet({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; saved?: string }>
}) {
  const owner = await requireOwner(await headers()).catch((e) => {
    if (e instanceof HttpError && e.status === 401) redirect("/login")
    throw e
  })
  const [{ rows, totals }, t, locale, { error, saved }] = await Promise.all([
    wallet(owner.userId),
    getT(),
    getLocale(),
    searchParams,
  ])
  const format = new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: owner.timeZone,
  })
  return (
    <PageLayout
      title={t("钱包")}
      description={t("集中管理付款方式和任务账单。按实际账单核对后，支出才计入合计。")}
    >
      <section className="card space-y-3">
        <h2 className="font-semibold">{t("已核对支出")}</h2>
        {totals.length ? (
          <div className="flex flex-wrap gap-4">
            {totals.map((r) => (
              <p className="text-xl font-semibold tabular-nums" key={r.currency}>
                {r.currency} {r.amount}
              </p>
            ))}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">{t("暂无已核对的扣款")}</p>
        )}
      </section>
      <VaultPanel paymentsOnly />
      <section id="payments" className="space-y-3 text-sm">
        <h2 className="font-semibold">{t("任务账单")}</h2>
        {error && (
          <p role="alert" className="text-destructive">
            {t(
              error === "amount"
                ? "填写三位币种代码和大于零的金额，最多四位小数"
                : "付款记录已变化，请刷新后核对"
            )}
          </p>
        )}
        {saved && <p role="status">{t("对账结果已保存")}</p>}
        {!rows.length && <p>{t("出现提交付款请求时，这里会显示对应任务与回执。")}</p>}
        {rows.map((r) => {
          const latest = r.history[0],
            state = latest?.outcome ?? "open"
          return (
            <article key={r.id} className="card space-y-3 [overflow-wrap:anywhere]">
              <header className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="font-semibold">
                  {r.merchant} · {r.amount}
                </h3>
                <Link
                  className="text-primary hover:underline"
                  href={"/tasks?task=" + r.task}
                >
                  {t("查看任务")}
                </Link>
              </header>
              <p className="text-xs text-muted-foreground">
                {format.format(r.created)} · {r.origin} · {r.method}
              </p>
              <p>
                {t(
                  r.dispatch === "unknown"
                    ? "提交结果未知，请核对账单，勿重复提交"
                    : r.dispatch === "succeeded"
                      ? "已点击提交，扣款以实际账单为准"
                      : r.dispatch === "failed"
                        ? "提交动作失败"
                        : r.dispatch === "intent"
                          ? "正在提交"
                          : r.status === "pending"
                            ? "等待处理付款请求"
                            : "尚无提交动作回执"
                )}
              </p>
              {r.page && (
                <p>
                  {t("网页状态：{0}", r.page)} · {t("订单号：{0}", r.receipt)}
                </p>
              )}
              {r.dispatch && r.dispatch !== "intent" && (
                <>
                  <p className="font-medium">
                    {t(reviewLabels[state])} {latest?.currency} {latest?.amount}
                  </p>
                  <details key={latest?.revision ?? 0}>
                    <summary className="cursor-pointer text-primary">
                      {t("核对或更正账单")}
                    </summary>
                    <form action={reconcile} className="mt-3 grid gap-3">
                      <input type="hidden" name="submission" value={r.id} />
                      <input
                        type="hidden"
                        name="revision"
                        value={latest?.revision ?? 0}
                      />
                      <div className="grid grid-cols-2 gap-2">
                        <label>
                          {t("币种")}
                          <Input
                            name="currency"
                            placeholder="USD"
                            maxLength={3}
                            defaultValue={latest?.currency ?? ""}
                          />
                        </label>
                        <label>
                          {t("实付金额")}
                          <Input
                            name="amount"
                            inputMode="decimal"
                            defaultValue={latest?.amount ?? ""}
                          />
                        </label>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {t("以下操作只记账，不会发起扣款或退款。")}
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {Object.entries(reviewLabels).map(
                          ([value, label]) =>
                            (value !== "open" || (latest && state !== "open")) && (
                              <Button
                                size="sm"
                                key={value}
                                name="outcome"
                                type="submit"
                                value={value}
                                variant={value === "paid" ? "default" : "outline"}
                              >
                                {t(value === "open" ? "撤销对账" : label)}
                              </Button>
                            )
                        )}
                      </div>
                    </form>
                  </details>
                </>
              )}
              {!!latest && (
                <details>
                  <summary className="cursor-pointer text-muted-foreground">
                    {t("对账历史（{0}）", r.history.length)}
                  </summary>
                  {r.history.map((h) => (
                    <p className="mt-2 text-xs" key={h.revision}>
                      {format.format(new Date(h.at))} · {t(reviewLabels[h.outcome])}{" "}
                      {h.currency} {h.amount}
                    </p>
                  ))}
                </details>
              )}
            </article>
          )
        })}
      </section>
    </PageLayout>
  )
}
