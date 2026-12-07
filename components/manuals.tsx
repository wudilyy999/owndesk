"use client"

import { useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import {
  manualMarkdown,
  manualCompilationInputSchema,
  manualDraftSchema,
  type Manual,
  type ManualCompilation,
  type ManualDraft,
} from "@/lib/manual-schema"
import type { ManualHistoryEntry } from "@/lib/evolution/manual-evolution"
import { translateMessage, useT } from "@/lib/i18n/client"

const field = "field block p-2.5"
async function api(path: string, body: unknown, method = "POST") {
  const response = await fetch(path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
  const result = await response.json()
  if (!response.ok) throw new Error(translateMessage(result.error))
  return result
}

async function submitNewTask(storageKey: string, payload: Record<string, unknown>) {
  const serialized = JSON.stringify(payload)
  const saved = sessionStorage.getItem(storageKey)
  const pending = saved
    ? JSON.parse(saved)
    : { payload: serialized, clientRequestId: crypto.randomUUID() }
  if (pending.payload !== serialized)
    throw new Error(
      translateMessage(
        "上次提交尚未确认。请保持原输入重试受理，或先到任务列表处理原任务。"
      )
    )
  sessionStorage.setItem(storageKey, JSON.stringify(pending))
  const result = await api("/api/tasks", {
    ...payload,
    clientRequestId: pending.clientRequestId,
  })
  sessionStorage.removeItem(storageKey)
  return result
}

export function ManualDraftForm({ source }: { source: { id: string; agentId: string } }) {
  const t = useT()

  const router = useRouter()
  const [name, setName] = useState("")
  const [purpose, setPurpose] = useState("")
  const [parameters, setParameters] = useState<
    { name: string; label: string; sourceValue: string }[]
  >([])
  const [preview, setPreview] = useState<ManualCompilation | null>(null)
  const [reviewed, setReviewed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const storageKey = `personal-agent:manual-compile:${source.id}`
  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(storageKey)
      if (!saved) return
      const input = manualCompilationInputSchema.parse(
        JSON.parse(JSON.parse(saved).payload).manualCompilation
      )
      if (input.sourceTaskId !== source.id)
        throw new Error(t("本地受理记录与来源任务不符"))
      setName(input.name)
      setPurpose(input.purpose)
      setParameters(input.parameters)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    }
  }, [source.id, storageKey, t])
  const change = () => {
    setPreview(null)
    setReviewed(false)
  }
  return (
    <form
      aria-label={t("生成操作手册")}
      className="space-y-4"
      onSubmit={async (event) => {
        event.preventDefault()
        setBusy(true)
        setError("")
        try {
          const input = {
            sourceTaskId: source.id,
            name,
            purpose,
            parameters,
            reviewed: true,
          }
          if (!preview) {
            setPreview(await api("/api/manuals/preview", input))
            return
          }
          if (!reviewed) throw new Error(t("请先审阅将发送给模型的依据"))
          const payload = {
            agentId: source.agentId,
            goal: t("生成操作手册：{0}", name),
            manualCompilation: input,
            budget: { maxSteps: 4 },
          }
          const result = await submitNewTask(storageKey, payload)
          router.push(`/?task=${encodeURIComponent(result.taskId)}`)
        } catch (cause) {
          setError(cause instanceof Error ? cause.message : String(cause))
        } finally {
          setBusy(false)
        }
      }}
    >
      <label className="block space-y-1.5">
        {t("手册名称")}
        <input
          className={field}
          required
          maxLength={100}
          value={name}
          onChange={(e) => {
            setName(e.target.value)
            change()
          }}
        />
      </label>
      <label className="block space-y-1.5">
        {t("要保留的做法")}
        <textarea
          className={field}
          required
          maxLength={2000}
          rows={3}
          placeholder={t(
            "描述适用场景和目标，例如：进入报表页面，按月份筛选并下载 CSV。不要填写密码或验证码。"
          )}
          value={purpose}
          onChange={(e) => {
            setPurpose(e.target.value)
            change()
          }}
        />
      </label>
      <fieldset className="space-y-3">
        <legend className="mb-2 text-sm font-medium">{t("可替换输入（可选）")}</legend>
        {parameters.map((parameter, index) => (
          <div className="grid gap-2 sm:grid-cols-[1fr_1fr_2fr_auto]" key={index}>
            {(["name", "label", "sourceValue"] as const).map((key) => (
              <input
                key={key}
                required
                className={field}
                aria-label={`${index + 1} ${key}`}
                placeholder={
                  {
                    name: t("参数名，如 month"),
                    label: t("名称，如月份"),
                    sourceValue: t("本次实际值，用于匹配；不会发送原值"),
                  }[key]
                }
                value={parameter[key]}
                onChange={(e) => {
                  setParameters((all) =>
                    all.map((p, i) => (i === index ? { ...p, [key]: e.target.value } : p))
                  )
                  change()
                }}
              />
            ))}
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setParameters((all) => all.filter((_, i) => i !== index))
                change()
              }}
            >
              {t("移除")}
            </Button>
          </div>
        ))}
        <Button
          type="button"
          variant="outline"
          disabled={parameters.length >= 8}
          onClick={() => {
            setParameters((all) => [...all, { name: "", label: "", sourceValue: "" }])
            change()
          }}
        >
          {t("添加输入")}
        </Button>
      </fieldset>
      <p className="text-sm leading-6 text-muted-foreground">
        {t(
          "先看一眼会用到哪些步骤，再生成手册草稿。截图和你输入的私人内容不会用来生成。草稿要你看过才会保存。"
        )}
      </p>
      {preview && (
        <div className="space-y-3 border-l-2 border-primary/30 pl-4">
          <details open>
            <summary className="cursor-pointer text-sm">
              {t("将发送给模型的依据")}
            </summary>
            <pre className="mt-2 max-h-64 overflow-auto rounded bg-muted p-3 text-xs break-all whitespace-pre-wrap">
              {JSON.stringify(preview, null, 2)}
            </pre>
          </details>
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              checked={reviewed}
              onChange={(e) => setReviewed(e.target.checked)}
            />
            {t("我已审阅上述内容，允许请求模型生成草稿。")}
          </label>
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm break-words text-destructive">
          {error}
        </p>
      )}
      <Button type="submit" disabled={busy || (!!preview && !reviewed)}>
        {busy ? t("处理中…") : preview ? t("生成手册草稿") : t("预览生成依据")}
      </Button>
    </form>
  )
}

export function ManualEditor({
  id,
  draft,
  demonstration = false,
}: {
  id: string
  draft: ManualDraft
  demonstration?: boolean
}) {
  const t = useT()

  const router = useRouter()
  const [value, setValue] = useState(draft)
  const [reviewed, setReviewed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const storageKey = `personal-agent:manual-edit:${id}`
  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(storageKey)
      if (saved) setValue(manualDraftSchema.parse(JSON.parse(saved)))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    }
  }, [storageKey])
  function edit(key: keyof ManualDraft, text: string) {
    const next = { ...value, [key]: text }
    setValue(next)
    setReviewed(false)
    try {
      sessionStorage.setItem(storageKey, JSON.stringify(next))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    }
  }
  return (
    <form
      aria-label={t("审阅操作手册")}
      className="space-y-4"
      onSubmit={async (event) => {
        event.preventDefault()
        setBusy(true)
        setError("")
        try {
          await api(
            demonstration ? "/api/demonstrations" : "/api/manuals",
            demonstration
              ? { action: "save", id, reviewed, draft: value }
              : { draftTaskId: id, reviewed, draft: value }
          )
          sessionStorage.removeItem(storageKey)
          router.refresh()
        } catch (cause) {
          setError(cause instanceof Error ? cause.message : String(cause))
        } finally {
          setBusy(false)
        }
      }}
    >
      <label className="block space-y-1.5">
        {t("手册名称")}
        <input
          className={field}
          required
          maxLength={100}
          value={value.name}
          onChange={(e) => edit("name", e.target.value)}
        />
      </label>
      <label className="block space-y-1.5">
        {t("何时使用")}
        <textarea
          className={field}
          required
          maxLength={500}
          rows={2}
          value={value.description}
          onChange={(e) => edit("description", e.target.value)}
        />
      </label>
      <label className="block space-y-1.5">
        {t("操作步骤与结果检查")}
        <textarea
          aria-label={t("操作步骤与结果检查")}
          className={`${field} leading-7`}
          required
          maxLength={12000}
          rows={14}
          value={value.body}
          onChange={(e) => edit("body", e.target.value)}
        />
      </label>
      <label className="flex items-start gap-2 text-sm leading-6">
        <input
          className="mt-1"
          type="checkbox"
          checked={reviewed}
          onChange={(e) => setReviewed(e.target.checked)}
        />
        {t(
          "我已审阅并移除秘密和过期坐标，允许 Agent 在相关新任务中按需参考。原任务成功不代表手册已验证。"
        )}
      </label>
      {error && (
        <p role="alert" className="text-sm break-words text-destructive">
          {error}
        </p>
      )}
      <Button type="submit" disabled={!reviewed || busy}>
        {busy ? t("保存中…") : t("保存并启用手册")}
      </Button>
    </form>
  )
}

export function ManualActions({
  manual,
  agents,
}: {
  manual: Manual
  agents: { id: string; name: string }[]
}) {
  const t = useT()

  const router = useRouter()
  const [agentId, setAgentId] = useState(agents[0]?.id ?? "")
  const [goal, setGoal] = useState("")
  const [desktop, setDesktop] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const storageKey = `personal-agent:manual-run:${manual.id}`
  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(storageKey)
      if (!saved) return
      const input = JSON.parse(JSON.parse(saved).payload)
      setAgentId(input.agentId)
      setGoal(input.goal)
      setDesktop(input.workstationChannel === "desktop")
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    }
  }, [storageKey])
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-3">
        <Button
          variant="outline"
          disabled={busy}
          onClick={async () => {
            setBusy(true)
            setError("")
            try {
              await api(
                "/api/manuals",
                { id: manual.id, enabled: !manual.enabled },
                "PATCH"
              )
              router.refresh()
            } catch (cause) {
              setError(cause instanceof Error ? cause.message : String(cause))
            } finally {
              setBusy(false)
            }
          }}
        >
          {manual.enabled ? t("停用手册") : t("启用手册")}
        </Button>
        <Button
          variant="ghost"
          onClick={() => {
            const url = URL.createObjectURL(
              new Blob([manualMarkdown(manual)], { type: "text/markdown;charset=utf-8" })
            )
            const link = document.createElement("a")
            link.href = url
            link.download = "SKILL.md"
            link.click()
            URL.revokeObjectURL(url)
          }}
        >
          {t("下载 SKILL.md")}
        </Button>
      </div>
      <ManualEvolutionControls manual={manual} agents={agents} />
      {manual.enabled && (
        <details>
          <summary className="cursor-pointer text-sm underline underline-offset-4">
            {t("用这份手册开始新任务")}
          </summary>
          <form
            className="mt-4 space-y-3"
            onSubmit={async (event) => {
              event.preventDefault()
              setBusy(true)
              setError("")
              try {
                const result = await submitNewTask(storageKey, {
                  agentId,
                  goal,
                  manualId: manual.id,
                  ...(desktop ? { workstationChannel: "desktop" } : {}),
                })
                router.push(`/?task=${encodeURIComponent(result.taskId)}`)
              } catch (cause) {
                setError(cause instanceof Error ? cause.message : String(cause))
              } finally {
                setBusy(false)
              }
            }}
          >
            <label className="block space-y-1.5">
              {t("执行 Agent")}
              <select
                className={field}
                required
                value={agentId}
                onChange={(e) => setAgentId(e.target.value)}
              >
                {agents.map((agent) => (
                  <option key={agent.id} value={agent.id}>
                    {agent.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block space-y-1.5">
              {t("本次目标和输入")}
              <textarea
                className={field}
                rows={3}
                required
                maxLength={16000}
                placeholder={
                  manual.parameters.map((p) => `${p.label}（${p.name}）`).join("、") ||
                  t("填写这次要完成的事")
                }
                value={goal}
                onChange={(e) => setGoal(e.target.value)}
              />
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={desktop}
                onChange={(e) => setDesktop(e.target.checked)}
              />
              {t("仅使用桌面截图和键鼠操作")}
            </label>
            <p className="text-sm text-muted-foreground">
              {t("助手会按手册重新做一遍，边做边看屏幕，最后检查结果。")}
            </p>
            <Button type="submit" disabled={busy || !agentId}>
              {busy ? t("受理中…") : t("开始新任务")}
            </Button>
          </form>
        </details>
      )}
      {error && (
        <p role="alert" className="text-sm break-words text-destructive">
          {error}
        </p>
      )}
    </div>
  )
}

function ManualEvolutionControls({
  manual,
  agents,
}: {
  manual: Manual
  agents: { id: string; name: string }[]
}) {
  const t = useT(),
    router = useRouter()
  const [history, setHistory] = useState<ManualHistoryEntry[] | null>(null)
  const [request, setRequest] = useState(""),
    [agentId, setAgentId] = useState(agents[0]?.id ?? ""),
    [autoAdopt, setAutoAdopt] = useState(false)
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("")
  const key = `personal-agent:manual-revise:${manual.id}`
  async function load() {
    const response = await fetch(
      `/api/manuals/evolution?id=${encodeURIComponent(manual.id)}`,
      { cache: "no-store" }
    )
    const value = await response.json()
    if (!response.ok) throw new Error(translateMessage(value.error))
    setHistory(value)
  }
  async function run(action: () => Promise<void>) {
    setBusy(true)
    setError("")
    try {
      await action()
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error))
    } finally {
      setBusy(false)
    }
  }
  return (
    <details className="space-y-3">
      <summary
        className="cursor-pointer text-sm"
        onClick={() => {
          if (!history) void run(load)
        }}
      >
        {t("改进手册与修订历史")} · {t("修订 {0}", manual.revision ?? 1)}
      </summary>
      <form
        className="space-y-3"
        onSubmit={(event) => {
          event.preventDefault()
          void run(async () => {
            const payload = {
                action: "revise",
                id: manual.id,
                agentId,
                request,
                autoAdopt,
              },
              serialized = JSON.stringify(payload),
              saved = sessionStorage.getItem(key)
            const pending = saved
              ? JSON.parse(saved)
              : { payload: serialized, requestId: crypto.randomUUID() }
            if (pending.payload !== serialized) throw new Error(t("请保持原输入重试受理"))
            sessionStorage.setItem(key, JSON.stringify(pending))
            const result = await api("/api/manuals/evolution", {
              ...payload,
              requestId: pending.requestId,
            })
            sessionStorage.removeItem(key)
            router.push(`/improvements#${result.objectiveId}`)
          })
        }}
      >
        <label className="block text-sm">
          {t("执行 Agent")}
          <select
            className={field}
            value={agentId}
            onChange={(event) => setAgentId(event.target.value)}
          >
            {agents.map((agent) => (
              <option key={agent.id} value={agent.id}>
                {agent.name}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-sm">
          {t("希望改进的做法")}
          <textarea
            className={field}
            required
            maxLength={2000}
            rows={3}
            value={request}
            onChange={(event) => setRequest(event.target.value)}
          />
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={autoAdopt}
            onChange={(event) => setAutoAdopt(event.target.checked)}
          />
          {t("评测通过后应用手册")}
        </label>
        <Button size="sm" disabled={busy || !agentId || !request.trim()}>
          {t("开始手册改进")}
        </Button>
      </form>
      {history?.map((entry) => (
        <div className="border-t border-edge py-2 text-sm" key={entry.revision}>
          <p>
            {t("修订 {0}", entry.revision)} · {entry.at}
            {entry.rollbackTo ? ` · ${t("恢复修订 {0}", entry.rollbackTo)}` : ""}
          </p>
          <details>
            <summary>{t("查看操作步骤")}</summary>
            <pre className="max-h-48 overflow-auto whitespace-pre-wrap">
              {entry.draft.body}
            </pre>
          </details>
          {entry.improvementId && (
            <a className="underline" href={`/improvements#${entry.improvementId}`}>
              {t("查看评测报告")}
            </a>
          )}
          {entry.revision !== (manual.revision ?? 1) && (
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  await api("/api/manuals/evolution", {
                    action: "rollback",
                    id: manual.id,
                    revision: entry.revision,
                    expectedRevision: manual.revision ?? 1,
                  })
                  await load()
                  router.refresh()
                })
              }
            >
              {t("恢复这份手册")}
            </Button>
          )}
        </div>
      ))}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </details>
  )
}
