"use client"
// The assistant's name, personality, daily rhythm, own activities and notifications.
import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { PushSettings } from "@/components/companion-push"
import type { Companion as CompanionRow } from "@/db/schema"
import type { TypingPace } from "@/lib/companion/pacing"
import { api, send, type View } from "./shared"
import { useT } from "@/lib/i18n/client"
const field = "space-y-1 text-sm"

type Rhythm = CompanionRow["rhythm"]
type Block = Rhythm["sleep"]

function BlockRow({
  block,
  onChange,
  onRemove,
  labeled,
}: {
  block: Block
  onChange: (block: Block) => void
  onRemove?: () => void
  labeled?: boolean
}) {
  const t = useT()

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Input
        type="time"
        className="w-28"
        value={block.start}
        onChange={(event) => onChange({ ...block, start: event.target.value })}
      />
      <span className="text-xs text-faint">{t("到")}</span>
      <Input
        type="time"
        className="w-28"
        value={block.end}
        onChange={(event) => onChange({ ...block, end: event.target.value })}
      />
      {labeled && (
        <Input
          className="w-32"
          placeholder={t("在做什么")}
          maxLength={40}
          value={block.label ?? ""}
          onChange={(event) => onChange({ ...block, label: event.target.value })}
        />
      )}
      {onRemove && (
        <Button type="button" size="sm" variant="ghost" onClick={onRemove}>
          {t("删除")}
        </Button>
      )}
    </div>
  )
}

// While she sleeps, naps or is away she still answers you, but does not browse or message first
function RhythmFields({
  rhythm,
  onChange,
}: {
  rhythm: Rhythm
  onChange: (rhythm: Rhythm) => void
}) {
  const t = useT()

  return (
    <fieldset className="space-y-2 rounded-xl border border-border p-3">
      <legend className="px-1 text-sm">{t("作息（按助手的时区）")}</legend>
      <p className="text-xs text-faint">
        {t(
          "睡觉、午休和外出时，它仍会回复你，但回得短、带着状态；不会自己上网，也不会主动发消息。"
        )}
      </p>
      <p className="text-xs">{t("睡觉")}</p>
      <BlockRow
        block={rhythm.sleep}
        onChange={(sleep) => onChange({ ...rhythm, sleep })}
      />
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={rhythm.nap !== null}
          onChange={(event) =>
            onChange({
              ...rhythm,
              nap: event.target.checked ? { start: "13:00", end: "14:00" } : null,
            })
          }
        />
        {t("午休")}
      </label>
      {rhythm.nap && (
        <BlockRow block={rhythm.nap} onChange={(nap) => onChange({ ...rhythm, nap })} />
      )}
      <p className="text-xs">{t("外出（上班、通勤等，最多 6 段）")}</p>
      {rhythm.away.map((block, index) => (
        <BlockRow
          key={index}
          labeled
          block={block}
          onChange={(next) =>
            onChange({
              ...rhythm,
              away: rhythm.away.map((old, i) => (i === index ? next : old)),
            })
          }
          onRemove={() =>
            onChange({ ...rhythm, away: rhythm.away.filter((_, i) => i !== index) })
          }
        />
      ))}
      {rhythm.away.length < 6 && (
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={() =>
            onChange({
              ...rhythm,
              away: [...rhythm.away, { start: "09:00", end: "12:00", label: t("上班") }],
            })
          }
        >
          {t("添加外出时段")}
        </Button>
      )}
    </fieldset>
  )
}
const personaFields = [
  ["personality", "性格"],
  ["speakingStyle", "说话方式"],
  ["background", "背景"],
  ["interests", "兴趣"],
  ["callsYou", "怎么称呼你"],
] as const

export function SettingsForm({
  view,
  onSaved,
}: {
  view: View
  onSaved: (view: View) => void
}) {
  const t = useT()

  const [form, setForm] = useState(view)
  const [adult, setAdult] = useState(false),
    [times, setTimes] = useState(view.lifeTimes.join(", ")),
    [message, setMessage] = useState(""),
    [error, setError] = useState("")
  const set = <K extends keyof View>(key: K, value: View[K]) =>
    setForm((old) => ({ ...old, [key]: value }))
  async function save() {
    setMessage("")
    setError("")
    try {
      const lifeTimes = times
        .split(/[,，\s]+/)
        .filter(Boolean)
        .map((time) => time.padStart(5, "0"))
      const saved = await api<CompanionRow>(
        "/api/companion",
        send("PATCH", {
          name: form.name,
          persona: form.persona,
          mode: form.mode,
          ...(adult ? { adultConfirmed: true } : {}),
          timeZone: form.timeZone,
          sharesPaused: form.sharesPaused,
          maxSharesPerDay: form.maxSharesPerDay,
          quietStart: form.quietStart,
          quietEnd: form.quietEnd,
          rhythm: form.rhythm,
          typingPace: form.typingPace,
          lifeEnabled: form.lifeEnabled,
          lifeTimes,
          lifeDailyBudgetMicros: form.lifeDailyBudgetMicros,
          lifeSessionMaxSteps: form.lifeSessionMaxSteps,
        })
      )
      onSaved({ ...saved, name: form.name })
      setMessage(t("已保存"))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    }
  }
  // The notification preview switch saves at once: it is not part of the long form below
  async function savePreview(value: boolean) {
    set("pushPreview", value)
    try {
      const saved = await api<CompanionRow>(
        "/api/companion",
        send("PATCH", { pushPreview: value })
      )
      onSaved({ ...view, ...saved, name: form.name })
    } catch (cause) {
      set("pushPreview", !value)
      setError(cause instanceof Error ? cause.message : String(cause))
    }
  }
  return (
    <section className="min-h-0 flex-1 space-y-4 overflow-y-auto pb-6">
      <label className={field}>
        {t("名字")}
        <Input
          value={form.name}
          maxLength={40}
          onChange={(event) => set("name", event.target.value)}
        />
      </label>
      {personaFields.map(([key, label]) => (
        <label key={key} className={field}>
          {t(label)}
          <Textarea
            rows={key === "callsYou" ? 1 : 2}
            value={form.persona[key]}
            onChange={(event) =>
              set("persona", { ...form.persona, [key]: event.target.value })
            }
          />
        </label>
      ))}
      <fieldset className={field}>
        <legend>{t("关系")}</legend>
        <div className="flex gap-2">
          {(["friend", "partner"] as const).map((mode) => (
            <Button
              key={mode}
              type="button"
              size="sm"
              variant={form.mode === mode ? "secondary" : "ghost"}
              onClick={() => set("mode", mode)}
            >
              {mode === "friend" ? t("朋友") : t("恋人")}
            </Button>
          ))}
        </div>
        {form.mode === "partner" && !view.adultConfirmedAt && (
          <label className="flex items-center gap-2 text-xs">
            <input
              type="checkbox"
              checked={adult}
              onChange={(event) => setAdult(event.target.checked)}
            />
            {t("我确认自己已年满 18 岁")}
          </label>
        )}
      </fieldset>
      <label className={field}>
        {t("时区")}
        <Input
          value={form.timeZone}
          onChange={(event) => set("timeZone", event.target.value)}
        />
      </label>
      <label className={field}>
        {t("打字节奏")}
        <select
          aria-label={t("打字节奏")}
          value={form.typingPace}
          onChange={(event) => set("typingPace", event.target.value as TypingPace)}
          className="h-9 w-full rounded-md border border-border bg-surface px-2 text-sm"
        >
          <option value="natural">{t("自然（像真人一样一条一条发）")}</option>
          <option value="fast">{t("快（间隔短一些）")}</option>
          <option value="off">{t("关闭（一次全部显示）")}</option>
        </select>
      </label>
      <RhythmFields rhythm={form.rhythm} onChange={(rhythm) => set("rhythm", rhythm)} />
      <fieldset className="space-y-2 rounded-xl border border-border p-3">
        <legend className="px-1 text-sm">{t("空闲活动")}</legend>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={form.lifeEnabled}
            onChange={(event) => set("lifeEnabled", event.target.checked)}
          />
          {t("没有任务时，让它按作息自己上网、读东西、写日记（会产生模型费用）")}
        </label>
        <label className={field}>
          {t("每天几点开始（最多 4 个，逗号分隔，如 10:30, 20:30）")}
          <Input value={times} onChange={(event) => setTimes(event.target.value)} />
        </label>
        <label className={field}>
          {t("每天费用上限（美元，最高 5）")}
          <Input
            type="number"
            min={0}
            max={5}
            step={0.05}
            placeholder={t("留空不限")}
            value={
              form.lifeDailyBudgetMicros === null ? "" : form.lifeDailyBudgetMicros / 1e6
            }
            onChange={(event) =>
              set(
                "lifeDailyBudgetMicros",
                event.target.value === ""
                  ? null
                  : Math.round(Number(event.target.value) * 1e6)
              )
            }
          />
        </label>
        <label className={field}>
          {t("每次最多步数（5–60）")}
          <Input
            type="number"
            min={5}
            max={60}
            placeholder={t("留空不限")}
            value={form.lifeSessionMaxSteps ?? ""}
            onChange={(event) =>
              set(
                "lifeSessionMaxSteps",
                event.target.value === "" ? null : Number(event.target.value)
              )
            }
          />
        </label>
        <p className="text-xs text-faint">
          {t(
            "上限留空就不限制。设了每天费用上限时，模型要先在“用量与预算”里有价格才会开始。"
          )}
        </p>
      </fieldset>
      <fieldset className="space-y-2 rounded-xl border border-border p-3">
        <legend className="px-1 text-sm">{t("主动分享")}</legend>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={form.sharesPaused}
            onChange={(event) => set("sharesPaused", event.target.checked)}
          />
          {t("暂停分享")}
        </label>
        <label className={field}>
          {t("每天最多几条（0–5）")}
          <Input
            type="number"
            min={0}
            max={5}
            value={form.maxSharesPerDay}
            onChange={(event) => set("maxSharesPerDay", Number(event.target.value))}
          />
        </label>
        <div className="flex gap-2">
          <label className={field}>
            {t("免打扰开始")}
            <Input
              value={form.quietStart}
              onChange={(event) => set("quietStart", event.target.value)}
            />
          </label>
          <label className={field}>
            {t("免打扰结束")}
            <Input
              value={form.quietEnd}
              onChange={(event) => set("quietEnd", event.target.value)}
            />
          </label>
        </div>
      </fieldset>
      <PushSettings
        preview={form.pushPreview}
        onPreview={(value) => void savePreview(value)}
      />
      {error && <p className="text-sm text-destructive">{error}</p>}
      {message && <p className="text-sm text-ok">{message}</p>}
      <Button onClick={() => void save()}>{t("保存")}</Button>
    </section>
  )
}
