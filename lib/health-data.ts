import { z } from "zod"
import { parseCsv } from "./artifact-checks"
export const measurements = {
  steps: "步数",
  sleepMinutes: "睡眠分钟",
  restingHeartRate: "静息心率",
  weightKg: "体重（千克）",
} as const
export const metrics = Object.keys(measurements) as (keyof typeof measurements)[]
export const healthDay = z
  .strictObject({
    date: z.iso.date(),
    steps: z.number().int().min(0).max(1000000).optional(),
    sleepMinutes: z.number().int().min(0).max(1440).optional(),
    restingHeartRate: z.number().positive().max(500).optional(),
    weightKg: z.number().positive().max(2000).optional(),
  })
  .refine((day) => metrics.some((k) => day[k] !== undefined))
export type HealthDay = z.infer<typeof healthDay>
export const healthDays = z
  .array(healthDay)
  .min(1)
  .max(10000)
  .refine((days) => new Set(days.map((d) => d.date)).size === days.length)
export function selectedDays(
  days: HealthDay[],
  fields: (keyof typeof measurements)[],
  start: string,
  end: string
) {
  return days
    .filter((d) => (!start || d.date >= start) && (!end || d.date <= end))
    .flatMap((day) => {
      const values: HealthDay = { date: day.date }
      for (const k of fields) if (day[k] != null) values[k] = day[k]
      return Object.keys(values).length > 1 ? [values] : []
    })
}
type DataSet = { source: string; days: HealthDay[] }
const ordered = (days: HealthDay[]) =>
  healthDays.parse(days).sort((a, b) => b.date.localeCompare(a.date))
export async function importHealth(file: File): Promise<DataSet[]> {
  if (/\.csv$/i.test(file.name)) {
    if (file.size > 4000000) throw new Error("CSV 文件过大")
    const [header, ...records] = parseCsv((await file.text()).replace(/^\uFEFF/, ""))
    if (!header?.includes("date") || new Set(header).size !== header.length)
      throw new Error("请按模板提供健康数据")
    const days = records.map((row) => {
      if (row.length !== header.length) throw new Error("请按模板提供健康数据")
      const day: HealthDay = { date: row[header.indexOf("date")] }
      for (const k of metrics) {
        const v = row[header.indexOf(k)]?.trim()
        if (v) day[k] = Number(v)
      }
      return day
    })
    return [{ source: "CSV", days: ordered(days) }]
  }
  if (!/\.xml$/i.test(file.name)) throw new Error("请选择 CSV 或 Apple 健康导出 XML")
  // Read Record tags across chunk boundaries. Never import the XML or merge
  // simultaneous step counts from different devices into a single total.
  type Bucket = {
    day: HealthDay
    sleep: [number, number][]
    latest: Record<string, number>
  }
  const sources = new Map<string, Map<string, Bucket>>()
  const instant = (s: string) =>
    Date.parse(s.replace(" ", "T").replace(/ ([+-]\d{2})(\d{2})$/, "$1:$2"))
  const reader = file.stream().pipeThrough(new TextDecoderStream()).getReader()
  let tail = "",
    closed = false
  for (;;) {
    const part = await reader.read()
    if (part.done) break
    const data = tail + part.value
    const stop = data.lastIndexOf(">") + 1
    tail = data.slice(stop)
    if (tail.length > 1024 * 1024) throw new Error("无法解析健康记录")
    const complete = data.slice(0, stop)
    closed ||= complete.includes("</HealthData>")
    for (const match of complete.matchAll(/<Record\s+([^>]+)>/g)) {
      const attrs = Object.fromEntries(
        [...match[1].matchAll(/(\w+)="([^"]*)"/g)].map((m) => [m[1], m[2]])
      )
      const { type, value, unit, sourceName, startDate, endDate } = attrs
      if (!startDate || !endDate || !sourceName || !value) continue
      const key =
        type === "HKQuantityTypeIdentifierStepCount" && unit === "count"
          ? "steps"
          : type === "HKQuantityTypeIdentifierRestingHeartRate" && unit === "count/min"
            ? "restingHeartRate"
            : type === "HKQuantityTypeIdentifierBodyMass" && ["kg", "lb"].includes(unit)
              ? "weightKg"
              : type === "HKCategoryTypeIdentifierSleepAnalysis" &&
                  value.startsWith("HKCategoryValueSleepAnalysisAsleep")
                ? "sleepMinutes"
                : null
      if (!key) continue
      const date = (key === "sleepMinutes" ? endDate : startDate).slice(0, 10)
      const start = instant(startDate),
        end = instant(endDate)
      if (!Number.isFinite(start) || !Number.isFinite(end) || end < start)
        throw new Error("无法解析健康记录")
      if (!sources.has(sourceName)) sources.set(sourceName, new Map())
      const rows = sources.get(sourceName)!
      if (!rows.has(date)) rows.set(date, { day: { date }, sleep: [], latest: {} })
      const bucket = rows.get(date)!,
        day = bucket.day
      if (key === "steps") day.steps = (day.steps ?? 0) + Number(value)
      else if (key === "sleepMinutes") bucket.sleep.push([start, end])
      else if (start >= (bucket.latest[key] ?? 0)) {
        day[key] =
          unit === "lb" ? Math.round(Number(value) * 45.359237) / 100 : Number(value)
        bucket.latest[key] = start
      }
    }
  }
  if (!closed || !sources.size) throw new Error("未找到完整的健康记录")
  return [...sources].map(([source, items]) => ({
    source,
    days: ordered(
      [...items.values()].map(({ day, sleep }) => {
        if (sleep.length) {
          let ms = 0,
            through = 0
          for (const [start, end] of sleep.sort((a, b) => a[0] - b[0])) {
            ms += Math.max(0, end - Math.max(start, through))
            through = Math.max(through, end)
          }
          day.sleepMinutes = Math.round(ms / 60000)
        }
        return day
      })
    ),
  }))
}
