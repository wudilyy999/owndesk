"use client"
import type { PersonalComparison } from "@/lib/evolution/comparison"
import { useT } from "@/lib/i18n/client"

export function PersonalComparisonView({
  comparison,
}: {
  comparison: PersonalComparison
}) {
  const t = useT()
  const checkLabels: Record<string, string> = {
    "quote totals and sources": "报价金额与来源",
    "explains comparison with citations": "解释比较与引用",
    "calendar time and zone": "日历时间与时区",
    "assigned followup and source": "跟进负责人和来源",
    "source index": "来源索引",
    "request retained": "保留原需求",
    "observable acceptance": "可观察验收",
    "trial rollback and data preservation": "试用、回退与数据保留",
    "independent evidence required": "独立验证依据",
    "date filter in delivered preview": "网页日期筛选",
    "selected manual loaded": "选中手册已加载",
  }
  const detailLabels: Record<string, string> = {
    "verified from artifact bytes": "已读取成果字节核验",
    "artifact content differs": "成果内容不同",
    "artifact could not be parsed": "成果无法解析",
    "file missing": "缺少成果文件",
    "verified from task tool receipt": "已从工具回执核验",
    "independent Chromium verified initial, filtered and restored entries":
      "独立浏览器核验筛选与恢复",
    "delivered preview did not filter and restore the expected entries":
      "网页未正确筛选或恢复",
    "preview file missing": "缺少预览文件",
  }
  const labels = {
    improved: "新版本更好",
    unchanged: "表现相同",
    regressed: "出现退步",
    incomparable: "条件不同，无法比较",
  }
  return (
    <section
      className="space-y-3 rounded-xl border border-edge bg-surface p-4"
      aria-label={t("日常任务比较")}
    >
      <p className="text-sm font-medium">
        {t("日常任务比较")} · {t(labels[comparison.decision])}
      </p>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead>
            <tr>
              <th>{t("版本")}</th>
              <th>{t("成果质量")}</th>
              <th>{t("人工接手")}</th>
              <th>{t("花费")}</th>
              <th>{t("耗时")}</th>
            </tr>
          </thead>
          <tbody>
            {(
              [
                ["旧版本", comparison.baselineSummary],
                ["新版本", comparison.candidateSummary],
              ] as const
            ).map(([label, result]) => (
              <tr key={label}>
                <td className="py-2">{t(label)}</td>
                <td>{Math.round(result.quality * 100)}%</td>
                <td>{result.humanInterventions}</td>
                <td>
                  {result.costMicros === null
                    ? t("费用未知")
                    : `$${(result.costMicros / 1_000_000).toFixed(4)}`}
                </td>
                <td>{(result.durationMs / 1000).toFixed(1)}s</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <details className="text-xs">
        <summary className="cursor-pointer">{t("查看每项成果与验证")}</summary>
        <div className="mt-2 space-y-3">
          {comparison.candidate.results.map((result) => (
            <div key={result.caseId}>
              <p className="font-medium">
                {result.caseId.endsWith("holdout") ? t("留出任务") : t("开发任务")} ·{" "}
                {result.caseId}
              </p>
              {result.failure && <p className="text-destructive">{result.failure}</p>}
              <ul>
                {result.checks.map((check) => (
                  <li key={check.name}>
                    {check.passed ? "✓" : "✗"} {t(checkLabels[check.name] ?? check.name)}{" "}
                    · {t(detailLabels[check.detail] ?? check.detail)}
                  </li>
                ))}
              </ul>
              <p>
                {result.artifacts
                  .map((file) => `${file.name} (${file.bytes} B)`)
                  .join(" · ")}
              </p>
              {result.artifacts.map((file) => (
                <details key={file.id}>
                  <summary>{file.name}</summary>
                  <pre className="max-h-48 overflow-auto break-all whitespace-pre-wrap">
                    {file.content}
                  </pre>
                </details>
              ))}
            </div>
          ))}
        </div>
      </details>
    </section>
  )
}
