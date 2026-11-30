import { comparisonSummary, type ComparisonResult } from "@/lib/report-comparison"
import { useT } from "@/lib/i18n/client"

export function ReportComparison({ result }: { result: ComparisonResult }) {
  const t = useT()

  const direction = { any: t("任意方向"), increase: t("增加"), decrease: t("减少") }[
    result.condition.direction
  ]
  return (
    <section
      aria-label={t("和上周比较")}
      className="mt-5 space-y-3 rounded-md border p-4 text-sm leading-6"
    >
      <h2 className="font-medium">{t("和上周比较")}</h2>
      <p>{comparisonSummary(result)}</p>
      <p className="text-muted-foreground">
        {t(
          "条件：{0}，变化幅度至少 {1}{2}",
          direction,
          result.condition.threshold,
          result.condition.kind === "percent" ? "%" : t("（原数值单位）")
        )}
        。
      </p>
      <p>
        {result.notification.send
          ? t("变化达到提醒条件，已通知你。")
          : t("变化不大，这次没有打扰你。")}
      </p>
      <div className="flex flex-wrap gap-4">
        <a
          href={`/api/artifacts/${encodeURIComponent(result.currentArtifactId)}`}
          className="underline underline-offset-4"
        >
          {t("下载上周的表")}
        </a>
        <a
          href={`/api/artifacts/${encodeURIComponent(result.baselineArtifactId)}`}
          className="underline underline-offset-4"
        >
          {t("下载前一周的表")}
        </a>
      </div>
    </section>
  )
}
