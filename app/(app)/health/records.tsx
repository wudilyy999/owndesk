"use client"
import { useMemo, useState } from "react"
import { useT } from "@/lib/i18n/client"
import {
  importHealth,
  metrics,
  selectedDays,
  measurements,
  type HealthDay,
} from "@/lib/health-data"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { healthAction } from "./actions"

export function Records({
  stored,
  revision,
  agents,
  request,
}: {
  stored: HealthDay[]
  revision: string
  request: string
  agents: { id: string; name: string }[]
}) {
  const t = useT()
  const [sets, setData] = useState<Awaited<ReturnType<typeof importHealth>>>([])
  const [busy, loading] = useState(false),
    [error, fail] = useState(false),
    [source, choose] = useState(0),
    [fields, setFields] = useState(metrics),
    [start, setStart] = useState(""),
    [end, setEnd] = useState("")
  const pending = sets.length > 0,
    days = pending ? sets[source].days : stored
  const chosen = useMemo(
    () => selectedDays(days, fields, start, end),
    [days, fields, start, end]
  )
  const columns = fields.filter((k) => chosen.some((row) => row[k] != null))
  const serialized = JSON.stringify(chosen)
  const invalid = !chosen.length || serialized.length > (pending ? 800000 : 13500)
  async function load(file: File) {
    loading(true)
    fail(false)
    setData([])
    choose(0)
    setStart("")
    setEnd("")
    setFields(metrics)
    try {
      setData(await importHealth(file))
    } catch {
      fail(true)
    } finally {
      loading(false)
    }
  }
  return (
    <div className="space-y-4 text-sm">
      <section className="card space-y-2">
        <label className="grid gap-2 font-medium">
          {t("导入健康记录")}
          <input
            type="file"
            accept=".csv,.xml"
            disabled={busy}
            className="max-w-full min-w-0"
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) void load(f)
              e.target.value = ""
            }}
          />
        </label>
        <p className="text-xs text-muted-foreground">
          {t("选择解压后的 Apple 健康 export.xml，或使用每日一行的 CSV。")}
        </p>
        <code className="block text-xs break-all">
          date,steps,sleepMinutes,restingHeartRate,weightKg
        </code>
        {busy && <p role="status">{t("正在本机整理数据…")}</p>}
        {error && (
          <p role="alert" className="text-destructive">
            {t("无法导入。请检查日期、指标、重复行和文件格式。")}
          </p>
        )}
      </section>
      {!!days.length && !busy && (
        <form action={healthAction} className="card grid min-w-0 grid-cols-1 gap-4">
          <h2 className="font-semibold">{t(pending ? "本机预览" : "已保存的日汇总")}</h2>
          <input type="hidden" name="revision" value={revision} />
          <input type="hidden" name="request" value={request} />
          {pending && (
            <label className="grid gap-1">
              {t("选择数据来源")}
              <select value={source} onChange={(e) => choose(Number(e.target.value))}>
                {sets.map((v, i) => (
                  <option value={i} key={i}>
                    {v.source}
                  </option>
                ))}
              </select>
            </label>
          )}
          <div className="flex flex-wrap gap-3">
            {metrics
              .filter((k) => days.some((d) => d[k] != null))
              .map((k) => (
                <label key={k} className="flex items-center gap-1">
                  <input
                    type="checkbox"
                    value={k}
                    name="metric"
                    checked={fields.includes(k)}
                    onChange={(e) =>
                      setFields(
                        e.target.checked ? [...fields, k] : fields.filter((v) => v !== k)
                      )
                    }
                  />
                  {t(measurements[k])}
                </label>
              ))}
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <label>
              {t("起始日期")}
              <Input
                name="start"
                type="date"
                value={start}
                onChange={(e) => setStart(e.target.value)}
              />
            </label>
            <label>
              {t("结束日期")}
              <Input
                name="end"
                type="date"
                value={end}
                onChange={(e) => setEnd(e.target.value)}
              />
            </label>
          </div>
          <p>{t("已选 {0} 天", chosen.length)}</p>
          {chosen.length > 0 && (
            <div
              className="max-h-80 min-w-0 overflow-auto rounded-lg border"
              tabIndex={0}
            >
              <table className="w-full text-left text-xs tabular-nums">
                <thead className="sticky top-0 bg-card">
                  <tr>
                    <th className="p-2">{t("日期")}</th>
                    {columns.map((k) => (
                      <th className="p-2" key={k}>
                        {t(measurements[k])}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {chosen.map((d) => (
                    <tr key={d.date} className="border-t">
                      <td className="p-2 whitespace-nowrap">{d.date}</td>
                      {columns.map((k) => (
                        <td key={k} className="p-2">
                          {d[k] ?? "—"}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {invalid && (
            <p role="status">
              {t(
                chosen.length
                  ? "选中的记录太多，请缩小日期范围"
                  : "请选择日期及要使用的指标"
              )}
            </p>
          )}
          {pending ? (
            <>
              <input type="hidden" name="days" value={serialized} />
              <div className="flex flex-wrap gap-2">
                <Button disabled={invalid} name="action" value="replace" type="submit">
                  {t(stored.length ? "用所选数据替换已保存记录" : "加密保存所选数据")}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => {
                    setData([])
                    setStart("")
                    setEnd("")
                    setFields(metrics)
                  }}
                >
                  {t("放弃导入")}
                </Button>
              </div>
            </>
          ) : (
            <>
              <label className="grid gap-1">
                {t("交给哪个助手")}
                <select name="agentId" required>
                  {agents.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </label>
              <Textarea
                name="goal"
                aria-label={t("分析要求")}
                placeholder={t("例如：比较这几天的步数和睡眠时长。")}
                maxLength={2000}
                required
              />
              <p className="text-xs text-muted-foreground">
                {t("提交后，选中的数据会写入这一条任务，并发给所选模型。")}
              </p>
              <Button type="submit" name="action" value="share" disabled={invalid}>
                {t("仅交办所选数据")}
              </Button>
            </>
          )}
        </form>
      )}
    </div>
  )
}
