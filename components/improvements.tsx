"use client"
// Self-improvement (B1): turn it on, follow each improvement, read the lab's report, and
// adopt / revise / abandon. Only a candidate whose every test passed can be adopted.
import { CandidateTrial } from "./candidate-trial"
import { EmptyState, PageLayout } from "@/components/page-header"
import { useEffect, useState } from "react"
import Link from "next/link"
import {
  Check,
  CircleDashed,
  MessageCircle,
  RotateCcw,
  ShieldCheck,
  Wrench,
  X,
} from "lucide-react"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { stageNames } from "@/components/improvement-cards"
import type { ImprovementOverview } from "@/lib/evolution/improvements"

const statusLabels: Record<string, string> = {
  working: "正在修改",
  ready: "可以上线",
  adopting: "正在上线",
  adopted: "已上线",
  abandoned: "已放弃",
}
const objectiveLabels: Record<string, string> = {
  active: "进行中",
  paused: "已暂停",
  achieved: "已完成",
  budget_limited: "已达上限",
  stopped: "已停止",
}

class ResponseError extends Error {
  constructor(
    readonly status: number,
    message: string
  ) {
    super(message)
  }
}
async function call(path: string, method: string, body: unknown) {
  const response = await fetch(path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
  const result = await response.json().catch(() => ({}))
  if (!response.ok)
    throw new ResponseError(response.status, result.error ?? `HTTP ${response.status}`)
  return result
}

const steps = [
  {
    icon: MessageCircle,
    title: "说出想法",
    text: "在对话里说想改哪里，确认要做的事和验收标准。",
  },
  { icon: Wrench, title: "自己动手", text: "助手在副本里改代码，并亲手试用改好的功能。" },
  {
    icon: ShieldCheck,
    title: "检查通过",
    text: "用测试数据跑一遍检查，全部通过才能上线。",
  },
  {
    icon: RotateCcw,
    title: "上线可退",
    text: "新版本出问题会自动换回旧版，任务和文件都在。",
  },
]

function Verdict({ status }: { status?: string }) {
  return status === "pass" ? (
    <Check className="mt-0.5 size-4 shrink-0 text-ok" aria-label="通过" />
  ) : status ? (
    <X className="mt-0.5 size-4 shrink-0 text-destructive" aria-label="没通过" />
  ) : (
    <CircleDashed className="mt-0.5 size-4 shrink-0 text-faint" aria-label="待检查" />
  )
}

export function Improvements({ initial }: { initial: ImprovementOverview }) {
  const [data, setData] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [notice, setNotice] = useState("")
  const [trialReset, setTrialReset] = useState<Record<string, number>>({})
  const [notes, setNotes] = useState<Record<string, string>>({})

  async function decide(
    id: string,
    body: { action: "adopt" | "abandon" | "revise"; note?: string; versionId?: string }
  ) {
    try {
      return await call(`/api/improvements/${id}`, "POST", body)
    } catch (cause) {
      if (
        body.action !== "adopt" ||
        !body.versionId ||
        (cause instanceof ResponseError && cause.status < 500)
      )
        throw cause
      const previous = data.improvements.find((x) => x.objectiveId === id)?.adoption
        ?.deploymentId
      setNotice("正在确认新版本是否上线成功，请稍候。")
      try {
        for (let attempt = 0; attempt < 60; attempt++) {
          const fresh = await refresh().catch(() => undefined)
          const record = fresh?.improvements.find((x) => x.objectiveId === id)?.adoption
          if (
            record?.versionId === body.versionId &&
            record.deploymentId &&
            record.deploymentId !== previous
          )
            return
          await new Promise((resolve) => setTimeout(resolve, 2000))
        }
        throw new Error("还没确认这次上线的结果，请到版本页查看。")
      } finally {
        setNotice("")
      }
    } finally {
      setTrialReset((old) => ({ ...old, [id]: (old[id] ?? 0) + 1 }))
    }
  }
  async function refresh() {
    const fresh = await fetch("/api/improvements", {
      cache: "no-store",
      signal: AbortSignal.timeout(4000),
    })
    if (fresh.ok) {
      const overview: ImprovementOverview = await fresh.json()
      setData(overview)
      return overview
    }
  }
  useEffect(() => {
    const timer = setInterval(() => void refresh().catch(() => {}), 10000)
    return () => clearInterval(timer)
  }, [])

  async function run(action: () => Promise<unknown>) {
    setBusy(true)
    setError("")
    try {
      await action()
      await refresh().catch(() => {})
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusy(false)
    }
  }

  return (
    <PageLayout
      title="自我改进"
      description="在对话里说想改什么，助手会在副本里改好并测试，通过后由你决定是否上线。出问题会自动退回上一个版本。"
    >
      {notice && <p role="status">{notice}</p>}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <ol className="grid gap-3 sm:grid-cols-4" aria-label="自我改进怎么用">
        {steps.map(({ icon: Icon, title, text }, index) => (
          <li
            key={title}
            className="rounded-2xl border border-border bg-surface p-4 shadow-2xs"
          >
            <div className="flex items-center gap-2 text-sm font-medium">
              <span className="flex size-7 items-center justify-center rounded-full bg-primary/10 text-primary">
                <Icon className="size-3.5" aria-hidden="true" />
              </span>
              {index + 1}. {title}
            </div>
            <p className="mt-2 text-xs leading-5 text-muted-foreground">{text}</p>
          </li>
        ))}
      </ol>
      <section
        aria-label="开关"
        className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-surface p-5 shadow-2xs"
      >
        <div className="text-sm">
          <p className="font-medium">自我改进：{data.enabled ? "已打开" : "已关闭"}</p>
          <p className="text-muted-foreground">
            {data.enabled
              ? "在对话里说出想改的地方就会开始。改动只用测试数据检查，你的聊天和账号不会被带进去。"
              : "打开后，就能在对话里让助手修改自己。"}
          </p>
        </div>
        <Button
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={() =>
            run(() => call("/api/improvements", "PATCH", { enabled: !data.enabled }))
          }
        >
          {data.enabled ? "关闭" : "打开"}
        </Button>
      </section>
      {data.improvements.length === 0 && (
        <EmptyState
          title="还没有改进"
          action={
            <Link
              href="/"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3 text-sm font-medium text-primary-foreground"
            >
              <MessageCircle className="size-3.5" aria-hidden="true" />
              去对话里提一个
            </Link>
          }
        >
          例如：“日记页加一个按日期搜索”，或“每天早上把我的目标进度发给我”。
        </EmptyState>
      )}
      {data.improvements.map((item) => {
        const last = item.candidates.at(-1)
        const evaluation = last?.evaluation
        const canAdopt = item.status === "ready" && evaluation?.passed && last?.versionId
        return (
          <article
            key={item.objectiveId}
            aria-label={`改进 ${item.title}`}
            className="card space-y-4"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-lg font-medium">{item.title}</h2>
              <span
                className={cn(
                  "rounded-full px-2.5 py-0.5 text-xs font-medium",
                  item.status === "ready" && "bg-ok/12 text-ok",
                  item.status === "adopted" && "bg-primary/10 text-primary",
                  ["working", "adopting"].includes(item.status) && "bg-warn/12 text-warn",
                  item.status === "abandoned" && "bg-muted text-muted-foreground"
                )}
                data-testid="improvement-status"
              >
                {statusLabels[item.status]}
                {item.objective ? ` · 目标${objectiveLabels[item.objective.status]}` : ""}
                {item.objective?.statusReason ? `（${item.objective.statusReason}）` : ""}
              </span>
            </div>
            <p className="text-sm text-muted-foreground">{item.request}</p>
            {item.autoAdopt === "on_pass" && (
              <p className="text-sm">检查全部通过后会自动上线。</p>
            )}
            {item.autoAdopt === "claimed" && item.status === "ready" && (
              <p className="text-sm">
                正在自动上线，结果见
                <Link href="/versions" className="underline">
                  版本页
                </Link>
                。
              </p>
            )}
            <ul className="space-y-1.5 text-sm" aria-label="验收要求">
              {item.checklist.map((entry) => {
                const verdict = evaluation?.acceptance.find((row) => row.item === entry)
                return (
                  <li key={entry} className="flex gap-2">
                    <Verdict status={verdict?.status} />
                    <span>
                      {entry}
                      {verdict?.note && (
                        <span className="text-muted-foreground"> — {verdict.note}</span>
                      )}
                    </span>
                  </li>
                )
              })}
            </ul>
            {item.adoption?.outcome === "auto_rolled_back" && (
              <p className="text-sm text-destructive">
                新版本上线后出了问题，已经自动换回上一个版本：{item.adoption.reason}
              </p>
            )}
            {item.adoption?.outcome === "not_started" && (
              <p className="text-sm text-destructive">
                这次没有上线，改好的版本还在。稍后可以再试。
              </p>
            )}
            {item.adoption?.outcome === "failed" && (
              <p className="text-sm text-destructive">
                换回旧版本还没完成，改进先暂停：{item.adoption.reason}
              </p>
            )}
            {last && (
              <div className="space-y-2 text-sm" data-testid="improvement-latest">
                <p className="font-medium">
                  第 {last.roundNo} 版：
                  {last.phase === "reforming"
                    ? "正在修改…"
                    : last.phase === "evaluating"
                      ? "正在检查…"
                      : evaluation?.passed
                        ? "全部检查通过"
                        : "没通过，正在重改"}
                </p>
                {last.development && (
                  <details>
                    <summary className="text-muted-foreground">
                      修改时试过 {last.development.checks.length} 次
                    </summary>
                    {last.development.checks.length === 0 && <p>还没有试过</p>}
                    {last.development.checks.map((c, i) => (
                      <div key={i} className="py-1">
                        <p>
                          {c.tree !== last.development!.tree ? "改动前 · " : ""}
                          {c.status === "pass"
                            ? "通过"
                            : c.status === "fail"
                              ? "失败"
                              : "没试出来"}{" "}
                          · {c.expected}
                        </p>
                        <details>
                          <summary>看到的结果</summary>
                          <pre className="break-words whitespace-pre-wrap">
                            {c.detail}
                          </pre>
                        </details>
                      </div>
                    ))}
                  </details>
                )}
                {last.claim && (
                  <p className="text-muted-foreground">助手的说明：{last.claim}</p>
                )}
                {evaluation && (
                  <ul className="flex flex-wrap gap-1.5" aria-label="检查结果">
                    {evaluation.stages.map((stage) => (
                      <li
                        key={stage.name}
                        className={cn(
                          "rounded-full border px-2.5 py-0.5 text-xs",
                          stage.status === "pass" && "border-ok/30 text-ok",
                          stage.status === "fail" &&
                            "w-full rounded-xl border-destructive/30 text-destructive",
                          stage.status === "skip" && "text-muted-foreground"
                        )}
                      >
                        {stage.status === "pass"
                          ? "✓"
                          : stage.status === "skip"
                            ? "–"
                            : "✕"}{" "}
                        {stageNames[stage.name] ?? stage.name}
                        {stage.counts
                          ? ` ${stage.counts.passed}/${stage.counts.total}`
                          : ""}
                        {stage.status === "fail" && (
                          <pre className="mt-1 max-h-40 overflow-auto text-xs whitespace-pre-wrap text-muted-foreground">
                            {stage.detail}
                          </pre>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
                {last.files && last.files.length > 0 && (
                  <details>
                    <summary className="cursor-pointer text-muted-foreground">
                      改了 {last.files.length} 个文件
                    </summary>
                    <ul className="text-xs">
                      {last.files.map((file) => (
                        <li key={file.path}>
                          {file.status} {file.path} +{file.added} −{file.removed}
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
                {evaluation && evaluation.acceptance.length > 0 && (
                  <ul className="space-y-1.5">
                    {evaluation.acceptance.map((check) => (
                      <li key={check.item} className="flex gap-2">
                        <Verdict status={check.status} />
                        <span>
                          {check.item}：{check.note}
                          {check.screenshot && (
                            <a
                              href={check.screenshot}
                              target="_blank"
                              rel="noreferrer"
                              className="ml-2 underline underline-offset-4"
                            >
                              看截图
                            </a>
                          )}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
            {item.status !== "abandoned" && item.status !== "adopted" && (
              <div className="space-y-3 border-t border-border pt-4">
                {canAdopt && (
                  <div className="flex flex-wrap items-center gap-2">
                    <CandidateTrial
                      key={`${canAdopt}:${trialReset[item.objectiveId] ?? 0}`}
                      objectiveId={item.objectiveId}
                      versionId={canAdopt}
                    />
                    <Button
                      size="sm"
                      disabled={busy}
                      onClick={() =>
                        run(() =>
                          decide(item.objectiveId, {
                            action: "adopt",
                            versionId: canAdopt,
                          })
                        )
                      }
                    >
                      上线这个版本
                    </Button>
                  </div>
                )}
                {item.status !== "adopting" && (
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-start">
                    <Textarea
                      aria-label="哪里要再改"
                      rows={2}
                      className="min-h-16 flex-1 resize-y"
                      placeholder="哪里不满意？"
                      value={notes[item.objectiveId] ?? ""}
                      onChange={(event) =>
                        setNotes({ ...notes, [item.objectiveId]: event.target.value })
                      }
                    />
                    <div className="flex shrink-0 gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy || !(notes[item.objectiveId] ?? "").trim()}
                        onClick={() =>
                          run(() =>
                            decide(item.objectiveId, {
                              action: "revise",
                              note: notes[item.objectiveId],
                            })
                          )
                        }
                      >
                        再改改
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={busy}
                        onClick={() =>
                          run(() =>
                            decide(item.objectiveId, {
                              action: "abandon",
                            })
                          )
                        }
                      >
                        放弃
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </article>
        )
      })}
    </PageLayout>
  )
}
