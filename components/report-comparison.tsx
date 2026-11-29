import { comparisonSummary, type ComparisonResult } from "@/lib/report-comparison"

export function ReportComparison({ result }: { result: ComparisonResult }) {
  const direction = { any: "任意方向", increase: "增加", decrease: "减少" }[
    result.condition.direction
  ]
  return (
    <section
      aria-label="和上周比较"
      className="mt-5 space-y-3 rounded-md border p-4 text-sm leading-6"
    >
      <h2 className="font-medium">和上周比较</h2>
      <p>{comparisonSummary(result)}</p>
      <p className="text-muted-foreground">
        条件：{direction}，变化幅度至少 {result.condition.threshold}
        {result.condition.kind === "percent" ? "%" : "（原数值单位）"}。
      </p>
      <p>
        {result.notification.send
          ? "变化达到提醒条件，已通知你。"
          : "变化不大，这次没有打扰你。"}
      </p>
      <div className="flex flex-wrap gap-4">
        <a
          href={`/api/artifacts/${encodeURIComponent(result.currentArtifactId)}`}
          className="underline underline-offset-4"
        >
          下载上周的表
        </a>
        <a
          href={`/api/artifacts/${encodeURIComponent(result.baselineArtifactId)}`}
          className="underline underline-offset-4"
        >
          下载前一周的表
        </a>
      </div>
    </section>
  )
}
