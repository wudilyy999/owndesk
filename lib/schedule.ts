// Adapted from the pinned MIT upstream lib/schedule.ts (MIT): schedule labels and weekday choices.
import type { RoutineSchedule, ObjectiveSchedule } from "@/db/schema"

export const WEEKDAYS = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"]

// Web pages pass their translator; chat channels and the worker keep the Chinese wording
type Translate = (text: string, ...values: unknown[]) => string
const fill: Translate = (text, ...values) =>
  text.replace(/\{(\d+)\}/g, (match, index: string) =>
    String(values[Number(index)] ?? match)
  )

export function describeSchedule(schedule: RoutineSchedule, t: Translate = fill) {
  switch (schedule.kind) {
    case "daily":
      return t("每天 {0}", schedule.time)
    case "weekdays":
      return t("工作日 {0}", schedule.time)
    case "weekly":
      return t("每{0} {1}", t(WEEKDAYS[schedule.day]), schedule.time)
    case "hourly":
      return t("每 {0} 小时", schedule.every)
    case "once":
      return t("一次性 {0}", schedule.at.replace("T", " "))
  }
}

export function describeObjectiveSchedule(
  plan?: ObjectiveSchedule | null,
  t: Translate = fill
) {
  return plan
    ? t(
        "{0}（{1}） · {2}",
        describeSchedule(plan.schedule, t),
        plan.timeZone,
        plan.missedRunPolicy === "skip" ? t("漏跑跳过") : t("漏跑只补最近一次")
      )
    : t("连续推进")
}
