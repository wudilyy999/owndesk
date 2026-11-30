import { Input } from "@/components/ui/input"
import { useT } from "@/lib/i18n/client"

export const defaultDelivery = {
  path: "",
  columns: "",
  minRows: 1,
  dateColumn: "",
  dateFrom: "",
  dateTo: "",
  review: false,
}

export function DeliveryOptions({
  maxSteps,
  stepLimit,
  setStepLimit,
  delivery,
  setDelivery,
}: {
  maxSteps: number | null
  stepLimit: string
  setStepLimit: (value: string) => void
  delivery: typeof defaultDelivery
  setDelivery: (delivery: typeof defaultDelivery) => void
}) {
  const t = useT()

  return (
    <details className="rounded-xl border border-border/80 bg-surface/80 px-4 py-3 text-sm shadow-2xs open:space-y-3">
      <summary className="cursor-pointer font-medium">
        {t("结果检查和步数（可选）")}
      </summary>
      <label className="mt-3 block space-y-1">
        {t("最多操作几步")}
        <Input
          aria-label={t("本次模型步骤上限")}
          type="number"
          min={1}
          max={maxSteps ?? 200}
          value={stepLimit}
          placeholder={maxSteps ? t("留空按设置，最多 {0} 步", maxSteps) : t("留空不限")}
          onChange={(event) => setStepLimit(event.target.value)}
        />
      </label>
      <label className="block space-y-1">
        {t("要交付的 CSV 文件")}
        <Input
          aria-label={t("CSV 文件路径")}
          value={delivery.path}
          onChange={(event) => setDelivery({ ...delivery, path: event.target.value })}
          placeholder={t("例如 report.csv")}
        />
      </label>
      <label className="block space-y-1">
        {t("必须有的列（英文逗号分隔）")}
        <Input
          aria-label={t("CSV 必需字段")}
          value={delivery.columns}
          onChange={(event) => setDelivery({ ...delivery, columns: event.target.value })}
          placeholder="date,amount"
        />
      </label>
      <label className="block space-y-1">
        {t("至少几行数据")}
        <Input
          aria-label={t("CSV 最少数据行")}
          type="number"
          min={0}
          value={delivery.minRows}
          onChange={(event) => setDelivery({ ...delivery, minRows: +event.target.value })}
        />
      </label>
      <label className="block space-y-1">
        {t("日期列")}
        <Input
          aria-label={t("CSV 日期字段")}
          value={delivery.dateColumn}
          onChange={(event) =>
            setDelivery({ ...delivery, dateColumn: event.target.value })
          }
        />
      </label>
      <div className="grid gap-3 sm:grid-cols-2 [&>label]:min-w-0 [&>label]:space-y-1">
        <label>
          {t("开始日期")}
          <Input
            aria-label={t("CSV 开始日期")}
            type="date"
            value={delivery.dateFrom}
            onChange={(event) =>
              setDelivery({ ...delivery, dateFrom: event.target.value })
            }
          />
        </label>
        <label>
          {t("结束日期")}
          <Input
            aria-label={t("CSV 结束日期")}
            type="date"
            value={delivery.dateTo}
            onChange={(event) => setDelivery({ ...delivery, dateTo: event.target.value })}
          />
        </label>
      </div>
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={delivery.review}
          onChange={(event) => setDelivery({ ...delivery, review: event.target.checked })}
        />
        {t("完成前先给我看一眼")}
      </label>
    </details>
  )
}
