"use client"
// Chat with the assistant: messages, confirmation cards and attachments in one thread.
// Chat-bubble ideas follow common companion apps (SillyTavern, AIRI); no code taken.
import { useCallback, useEffect, useRef, useState } from "react"
import { WorkstationAccessPicker } from "@/components/workstation-access-picker"
import type { WorkstationAccess } from "@/lib/agent/workstation-access"
import type { ObjectiveProposal } from "@/lib/companion/objectives"
import { describeObjectiveSchedule } from "@/lib/schedule"
import { ArrowUp, CalendarClock, Globe, ImagePlus, Sparkles } from "lucide-react"
import { VoiceDialog } from "@/components/voice-dialog"
import { Dictation } from "@/components/dictation"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { UploadPicker } from "@/components/upload-picker"
import type { UploadReference } from "@/lib/uploads"
import { CompanionTask } from "@/components/companion-task"
import { cn } from "@/lib/utils"
import {
  ImprovementProposalCard,
  ImprovementReportCard,
} from "@/components/improvement-cards"
import type { CompanionMessage } from "@/db/schema"
import type { TypingPace } from "@/lib/companion/pacing"
import { api, send, when } from "./shared"
import { translateMessage, useT } from "@/lib/i18n/client"
// Copy that also works on plain http (clipboard API needs a secure context)
async function copyText(value: string) {
  try {
    await navigator.clipboard.writeText(value)
    return
  } catch {
    const area = document.createElement("textarea")
    area.value = value
    area.setAttribute("readonly", "")
    area.style.position = "fixed"
    area.style.opacity = "0"
    document.body.appendChild(area)
    area.select()
    const ok = document.execCommand("copy")
    area.remove()
    if (!ok) throw new Error(translateMessage("复制失败"))
  }
}

function Bubble({
  message,
  zone,
  onAnswer,
  onObjective,
  onMemory,
  onImprovement,
  actions,
}: {
  message: CompanionMessage
  zone: string
  onAnswer: (
    id: string,
    action: "confirm" | "cancel",
    access?: WorkstationAccess | ""
  ) => void
  onObjective: (id: string, action: "confirm" | "cancel") => void
  onImprovement: () => void
  onMemory: (memoryId: string, action: "accept" | "dismiss") => void
  actions?: React.ReactNode
}) {
  const t = useT()

  const [access, setAccess] = useState<WorkstationAccess | "">("")
  const mine = message.role === "user"
  const meta = (message.metadata ?? {}) as {
    goal?: string
    objectiveId?: string
    proposal?: ObjectiveProposal
    status?: string
    memoryId?: string
    activityId?: string
    hasImage?: boolean
    imageId?: string
    attachments?: UploadReference[]
    activityBrief?: boolean
    libraryEntryId?: string
    followupSourceId?: string
    taskId?: string
    automatic?: boolean
  }
  // Merge cards from before the model decided merges are no longer shown
  if (message.kind === "memory_merge") return null
  return (
    <div
      className={cn("flex flex-col gap-0.5", mine ? "items-end" : "items-start")}
      data-message-id={message.id}
      data-role={message.role}
    >
      <div
        title={when(message.createdAt, zone)}
        className={cn(
          "max-w-[85%] px-3.5 py-2.5 text-[14.5px] leading-relaxed break-words whitespace-pre-wrap",
          mine
            ? "rounded-2xl rounded-br-md bg-primary bg-linear-to-b from-white/10 to-transparent text-primary-foreground shadow-[inset_0_1px_0_oklch(1_0_0/0.2),0_2px_8px_-3px_oklch(0.5_0.13_43/0.45)]"
            : message.kind === "chat"
              ? "rounded-2xl rounded-bl-md border border-edge bg-surface shadow-tile"
              : "w-full max-w-md rounded-2xl border border-primary/25 bg-surface bg-linear-to-b from-primary/[0.045] to-transparent p-4 shadow-[inset_0_1px_0_oklch(1_0_0/0.85),0_2px_6px_-2px_oklch(0.5_0.1_43/0.16),0_16px_32px_-18px_oklch(0.55_0.14_43/0.45)]"
        )}
      >
        {message.kind === "errand_proposal" ? (
          <div className="space-y-2">
            <p className="text-xs font-medium text-primary">
              {meta.automatic ? t("已开始处理") : t("要我去电脑上办这件事吗？")}
            </p>
            <p className="font-medium">{meta.goal}</p>
            {meta.status === "pending" ? (
              <div className="space-y-2">
                <WorkstationAccessPicker value={access} onChange={setAccess} />
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    onClick={() => onAnswer(message.id, "confirm", access)}
                  >
                    {t("确认，去办")}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => onAnswer(message.id, "cancel")}
                  >
                    {t("不用了")}
                  </Button>
                </div>
              </div>
            ) : (
              <p className="text-xs text-faint">
                {meta.status === "cancelled" ? t("已取消") : t("已确认")}
              </p>
            )}
          </div>
        ) : message.kind === "objective_proposal" && meta.proposal ? (
          <div className="space-y-2" data-testid="objective-proposal">
            <p className="text-xs font-medium text-primary">
              {t("要我长期去做这件事吗？")}
            </p>
            <p className="font-medium">{meta.proposal.title}</p>
            <p>{meta.proposal.objective}</p>
            <p className="text-xs">
              {describeObjectiveSchedule(meta.proposal.schedulePlan, t)}
            </p>
            {meta.proposal.doneCriteria && (
              <p className="text-xs">{t("完成标准：{0}", meta.proposal.doneCriteria)}</p>
            )}
            <p className="text-xs text-faint">
              {[
                meta.proposal.budget.maxCostMicros !== undefined &&
                  t(
                    "花费上限 ${0}",
                    (meta.proposal.budget.maxCostMicros / 1_000_000).toFixed(2)
                  ),
                meta.proposal.budget.maxRounds !== undefined &&
                  t("最多 {0} 轮", meta.proposal.budget.maxRounds),
                meta.proposal.budget.deadlineAt &&
                  t("截止 {0}", when(new Date(meta.proposal.budget.deadlineAt), zone)),
                meta.proposal.completionContract.requireHumanReview &&
                  t("完成时需要你确认"),
              ]
                .filter(Boolean)
                .join(" · ") || t("没有上限（每月预算照常生效）")}
            </p>
            {meta.status === "pending" ? (
              <div className="flex gap-2">
                <Button size="sm" onClick={() => onObjective(message.id, "confirm")}>
                  {t("确认，开始")}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => onObjective(message.id, "cancel")}
                >
                  {t("不用了")}
                </Button>
              </div>
            ) : (
              <p className="text-xs text-faint">
                {meta.status === "cancelled" ? (
                  t("已取消")
                ) : (
                  <a href="/objectives" className="underline underline-offset-4">
                    {t("已开始，到长期目标页查看")}
                  </a>
                )}
              </p>
            )}
          </div>
        ) : message.kind === "improvement_proposal" ? (
          <ImprovementProposalCard message={message} onChanged={onImprovement} />
        ) : message.kind === "improvement_report" ? (
          <ImprovementReportCard message={message} />
        ) : message.kind === "memory_candidate" ? (
          <div className="space-y-2">
            <p className="text-xs font-medium text-primary">
              {t("我想把这件事记下来，可以吗？")}
            </p>
            <p>{message.content}</p>
            {meta.status === "pending" ? (
              <div className="flex gap-2">
                <Button size="sm" onClick={() => onMemory(meta.memoryId!, "accept")}>
                  {t("记住")}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => onMemory(meta.memoryId!, "dismiss")}
                >
                  {t("不用记")}
                </Button>
              </div>
            ) : (
              <p className="text-xs text-faint">
                {meta.status === "accepted" ? t("已记住") : t("没有记")}
              </p>
            )}
          </div>
        ) : (
          <>
            {meta.imageId && <Picture id={meta.imageId} />}
            {meta.attachments?.map((file) => (
              <a
                key={file.id}
                href={`/api/uploads/${file.id}`}
                className="block text-xs underline"
              >
                {file.name}
              </a>
            ))}
            {message.content}
            {message.kind === "objective_update" && meta.followupSourceId && (
              <a
                className="block underline"
                href={
                  "/library?source=chat&followup=1&id=" +
                  encodeURIComponent(meta.followupSourceId)
                }
              >
                {t("核对原话并加入跟进")}
              </a>
            )}
            {message.kind === "objective_update" && meta.activityBrief && (
              <a href="/activity" className="block underline">
                {t("打开活动中心")}
              </a>
            )}
            {message.kind === "objective_update" && meta.libraryEntryId && (
              <a
                className="block underline"
                href={"/library?entry=" + encodeURIComponent(meta.libraryEntryId)}
              >
                {t("查看跟进事项")}
              </a>
            )}
            {meta.hasImage && meta.activityId && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={`/api/companion/images/${meta.activityId}`}
                alt={t("页面截图")}
                loading="lazy"
                className="mt-2 max-h-60 rounded-lg border border-border"
              />
            )}
          </>
        )}
      </div>
      {meta.taskId && message.kind === "errand_proposal" && (
        <CompanionTask taskId={meta.taskId} />
      )}
      {actions}
    </div>
  )
}

// Append messages the list does not have yet
const addNew = (old: CompanionMessage[], added: CompanionMessage[]) => {
  const known = new Set(old.map((row) => row.id))
  return [...old, ...added.filter((row) => !known.has(row.id))]
}

const actionButton =
  "rounded px-1.5 py-0.5 text-xs text-faint hover:bg-elevated hover:text-foreground disabled:opacity-50"

const examplePrompts = [
  {
    icon: Globe,
    title: "读网页做摘要",
    prompt: "读一下这个网页，总结三个要点，做成可以下载的 brief.md",
  },
  {
    icon: CalendarClock,
    title: "每天整理邮件",
    prompt: "每天早上 9 点帮我整理新邮件里需要回复的事",
  },
  {
    icon: Sparkles,
    title: "改进你自己",
    prompt: "给日记页加一个按日期搜索，改好后让我试用再上线",
  },
]

export function Chat({
  agentId,
  zone,
  pace,
}: {
  agentId: string
  zone: string
  pace: TypingPace
}) {
  const t = useT()

  const [voice, setVoice] = useState(false)
  const [files, setFiles] = useState<UploadReference[]>([])
  const [filesUploading, setFilesUploading] = useState(false)
  const [messages, setMessages] = useState<CompanionMessage[]>([])
  const [text, setText] = useState(""),
    [streaming, setStreaming] = useState(""),
    [typing, setTyping] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [editing, setEditing] = useState<{ id: string; text: string } | null>(null),
    [copied, setCopied] = useState(""),
    [picture, setPicture] = useState<{ id: string; url: string } | null>(null),
    [uploading, setUploading] = useState(false)
  const picker = useRef<HTMLInputElement>(null)
  const bottom = useRef<HTMLDivElement>(null)
  // The poll below must not replace the list while bubbles are being "typed": it would show
  // bubbles ahead of their turn and the stream would add them a second time
  const running = useRef(false)
  const refresh = useCallback(async () => {
    try {
      const rows = await api<CompanionMessage[]>("/api/companion/messages")
      if (!running.current) setMessages(rows)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    }
  }, [])
  useEffect(() => {
    void refresh()
    // Shares and errand results arrive from the worker while this page is open
    const timer = setInterval(() => {
      if (!document.hidden && !running.current) void refresh()
    }, 15000)
    // Coming back from a notification: show what she wrote right away
    const shown = () => {
      if (!document.hidden && !running.current) void refresh()
    }
    document.addEventListener("visibilitychange", shown)
    return () => {
      clearInterval(timer)
      document.removeEventListener("visibilitychange", shown)
    }
  }, [refresh])
  useEffect(() => {
    bottom.current?.scrollIntoView({ block: "end" })
  }, [messages, streaming, typing])

  // One request: a new message, or a redo of the latest turn. Events come as bubbles are "typed".
  async function run(body: unknown, read?: (message: string) => void) {
    if (running.current) return false
    running.current = true
    setBusy(true)
    setError("")
    setTyping(true)
    try {
      const response = await fetch("/api/companion/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      })
      if (!response.ok || !response.body)
        throw new Error((await response.json()).error ?? t("发送失败"))
      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
      let buffer = ""
      for (;;) {
        const { value: chunk, done } = await reader.read()
        if (done) break
        buffer += chunk
        const events = buffer.split("\n\n")
        buffer = events.pop()!
        for (const raw of events) {
          const name = /^event: (.*)$/m.exec(raw)![1]
          const data = JSON.parse(/^data: (.*)$/m.exec(raw)![1])
          if (name === "user") setMessages((old) => addNew(old, [data.message]))
          else if (name === "superseded")
            setMessages((old) => old.filter((row) => !data.ids.includes(row.id)))
          else if (name === "typing") setTyping(data.on)
          // With "off" the text streams in as before; otherwise she is "typing" until a bubble lands
          else if (name === "delta") {
            if (pace === "off") setStreaming((old) => old + data.text)
          } else if (name === "messages") {
            setStreaming("")
            setTyping(false)
            setMessages((old) => addNew(old, data.messages))
            if (read)
              for (const row of data.messages as CompanionMessage[])
                if (row.role === "assistant" && row.kind === "chat") read(row.content)
          } else if (name === "error") throw new Error(translateMessage(data.error))
        }
      }
      return true
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
      // A failed redo puts the old answer back; the server has already restored it
      running.current = false
      await refresh()
      return false
    } finally {
      running.current = false
      setStreaming("")
      setTyping(false)
      setBusy(false)
    }
  }

  async function submit(spoken?: string, read?: (message: string) => void) {
    const value = (spoken ?? text).trim()
    if ((!value && !picture && !files.length) || busy || uploading || filesUploading)
      return
    const imageId = picture?.id
    setText("")
    setPicture(null)
    const attachmentIds = files.map((file) => file.id)
    setFiles([])
    const payload = {
      text: value,
      imageId,
      ...(attachmentIds.length ? { attachmentIds } : {}),
    }
    const key = `personal-agent:chat-request:${agentId}`
    const saved = sessionStorage.getItem(key)
    const previous = saved
      ? (JSON.parse(saved) as { payload: typeof payload; clientRequestId: string })
      : null
    const request =
      previous && JSON.stringify(previous.payload) === JSON.stringify(payload)
        ? previous
        : { payload, clientRequestId: crypto.randomUUID() }
    sessionStorage.setItem(key, JSON.stringify(request))
    if (
      await run({ ...request.payload, clientRequestId: request.clientRequestId }, read)
    ) {
      sessionStorage.removeItem(key)
      return true
    } else {
      setText(value)
      setPicture(picture)
      setFiles(files)
      return false
    }
  }

  async function upload(file: File | undefined) {
    if (!file) return
    setError("")
    setUploading(true)
    try {
      const form = new FormData()
      form.set("file", file)
      const response = await fetch("/api/companion/uploads", {
        method: "POST",
        body: form,
      })
      const result = await response.json()
      if (!response.ok) throw new Error(translateMessage(result.error))
      setPicture({ id: result.id, url: URL.createObjectURL(file) })
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setUploading(false)
      if (picker.current) picker.current.value = ""
    }
  }

  async function copy(message: CompanionMessage) {
    try {
      await copyText(message.content)
      setCopied(message.id)
      setTimeout(() => setCopied((id) => (id === message.id ? "" : id)), 1500)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    }
  }

  async function remember(memoryId: string, action: "accept" | "dismiss") {
    try {
      await api(`/api/companion/memories/${memoryId}/review`, send("POST", { action }))
      await refresh()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    }
  }

  async function answerObjective(id: string, action: "confirm" | "cancel") {
    try {
      await api(`/api/companion/objectives/${id}`, send("POST", { action }))
      await refresh()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    }
  }

  async function answer(
    id: string,
    action: "confirm" | "cancel",
    access: WorkstationAccess | "" = ""
  ) {
    try {
      await api(
        `/api/companion/errands/${id}`,
        send("POST", {
          action,
          ...(access ? { workstationAccess: access } : {}),
        })
      )
      await refresh()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    }
  }

  // Same rule as the server: only the latest web turn can be redone
  const lastUser = messages.findLastIndex((row) => row.role === "user")
  const round = lastUser === -1 ? [] : messages.slice(lastUser + 1)
  const userRow = lastUser === -1 ? null : messages[lastUser]
  const redone = Number((userRow?.metadata as { redo?: number } | null)?.redo ?? 0)
  const redoable =
    !busy &&
    !!userRow &&
    userRow.kind === "chat" &&
    userRow.channel === "web" &&
    round.every(
      (row) =>
        row.channel === "web" &&
        (row.kind === "chat" ||
          ((row.kind === "memory_candidate" ||
            row.kind === "errand_proposal" ||
            row.kind === "objective_proposal" ||
            row.kind === "improvement_proposal") &&
            (row.metadata as { status?: string } | null)?.status === "pending"))
    )
  const lastReply = redoable && round.length ? round[round.length - 1] : null

  return (
    <section className="flex min-h-0 flex-1 flex-col gap-3">
      <div
        className="-mx-1 flex-1 space-y-2 overflow-y-auto px-1 py-2"
        data-testid="chat-log"
      >
        {messages.length === 0 && !busy && (
          <div className="mx-auto max-w-xl space-y-6 pt-[12vh] pb-8 text-center">
            <div className="space-y-2">
              <p className="font-serif text-[28px] leading-tight font-semibold tracking-tight">
                {t("想让我帮你做什么？")}
              </p>
              <p className="text-sm text-muted-foreground">
                {t("聊天、查资料，或者把电脑上的事交给我。需要动手时我会先问你。")}
              </p>
            </div>
            <div className="grid gap-2.5 text-left sm:grid-cols-3">
              {examplePrompts.map(({ icon: Icon, title, prompt }) => (
                <button
                  key={title}
                  type="button"
                  className="group tile tile-interactive p-3.5 text-sm"
                  onClick={() => setText(t(prompt))}
                >
                  <Icon className="mb-2 size-4 text-primary" aria-hidden="true" />
                  <span className="block font-medium">{t(title)}</span>
                  <span className="mt-1 block text-xs leading-5 text-muted-foreground">
                    {t(prompt)}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}
        {messages.map((message) => {
          const plain = message.kind === "chat"
          const mine = message.role === "user"
          const isEditing = editing?.id === message.id
          return isEditing ? (
            <div key={message.id} className="flex flex-col items-end gap-1">
              <Textarea
                aria-label={t("编辑消息")}
                rows={2}
                value={editing.text}
                maxLength={4000}
                onChange={(event) =>
                  setEditing({ id: message.id, text: event.target.value })
                }
                className="max-w-[80%]"
              />
              <div className="flex gap-1">
                <Button
                  size="sm"
                  disabled={(!editing.text.trim() && !hasPicture(message)) || busy}
                  onClick={() => {
                    const value = editing.text.trim()
                    setEditing(null)
                    void run({ redo: "edit", text: value })
                  }}
                >
                  {t("保存并重发")}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setEditing(null)}>
                  {t("取消")}
                </Button>
              </div>
            </div>
          ) : (
            <Bubble
              key={message.id}
              message={message}
              zone={zone}
              onAnswer={answer}
              onObjective={answerObjective}
              onImprovement={() => void refresh()}
              onMemory={remember}
              actions={
                plain ? (
                  <div className="flex gap-0.5">
                    <button
                      type="button"
                      className={actionButton}
                      onClick={() => void copy(message)}
                    >
                      {copied === message.id ? t("已复制") : t("复制")}
                    </button>
                    <a
                      className={actionButton}
                      href={"/library?source=chat&id=" + encodeURIComponent(message.id)}
                    >
                      {t("记到资料库")}
                    </a>
                    {mine && redoable && message.id === userRow?.id && (
                      <button
                        type="button"
                        className={actionButton}
                        onClick={() =>
                          setEditing({ id: message.id, text: message.content })
                        }
                      >
                        {t("编辑")}
                      </button>
                    )}
                    {!mine && lastReply?.id === message.id && redone < 3 && (
                      <button
                        type="button"
                        className={actionButton}
                        onClick={() => void run({ redo: "regenerate" })}
                      >
                        {t("重说")}
                      </button>
                    )}
                  </div>
                ) : lastReply?.id === message.id && redone < 3 ? (
                  <div className="flex gap-0.5">
                    <button
                      type="button"
                      className={actionButton}
                      onClick={() => void run({ redo: "regenerate" })}
                    >
                      {t("重说")}
                    </button>
                  </div>
                ) : undefined
              }
            />
          )
        })}
        {streaming && (
          <div className="flex justify-start">
            <div className="max-w-[80%] rounded-2xl bg-elevated px-3 py-2 text-sm break-words whitespace-pre-wrap">
              {streaming}
            </div>
          </div>
        )}
        {typing && !streaming && (
          <div className="flex justify-start" data-testid="typing-indicator">
            <div
              role="status"
              aria-label={t("正在输入")}
              className="flex items-center gap-1 rounded-2xl bg-elevated px-3 py-3"
            >
              {[0, 1, 2].map((dot) => (
                <span
                  key={dot}
                  className="size-1.5 animate-bounce rounded-full bg-faint"
                  style={{ animationDelay: `${dot * 150}ms` }}
                />
              ))}
            </div>
          </div>
        )}
        <div ref={bottom} />
      </div>
      {error && <p className="text-sm text-destructive">{error}</p>}
      {picture && (
        <div className="flex items-center gap-2" data-testid="picture-preview">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={picture.url}
            alt={t("要发送的图片")}
            className="h-14 w-14 rounded-lg border border-border object-cover"
          />
          <Button size="sm" variant="ghost" onClick={() => setPicture(null)}>
            {t("去掉")}
          </Button>
        </div>
      )}
      <form
        className="space-y-2 rounded-2xl border border-edge bg-surface p-2 shadow-raised transition-shadow focus-within:border-primary/40 focus-within:ring-3 focus-within:ring-ring/15"
        onSubmit={(event) => {
          event.preventDefault()
          if (!voice) void submit()
        }}
      >
        <Input
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder={t("发消息")}
          disabled={busy || voice}
          maxLength={4000}
          className="h-11 border-0 bg-transparent text-[15px] shadow-none focus-visible:ring-0"
        />
        <div className="flex flex-wrap items-center gap-1.5 px-1">
          <VoiceDialog
            disabled={
              busy ||
              !!text ||
              !!picture ||
              !!files.length ||
              filesUploading ||
              uploading ||
              !!editing
            }
            onActive={setVoice}
            send={async (value, read) => !!(await submit(value, read))}
          />
          {!voice && (
            <>
              <UploadPicker
                agentId={agentId}
                files={files}
                onChange={setFiles}
                disabled={busy}
                onBusy={setFilesUploading}
              />
              <input
                ref={picker}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                className="hidden"
                data-testid="picture-input"
                onChange={(event) => void upload(event.target.files?.[0])}
              />
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-label={t("发图片")}
                title={t("发图片（最大 10 MB）")}
                disabled={busy || uploading}
                onClick={() => picker.current?.click()}
              >
                <ImagePlus aria-hidden="true" />
                {uploading ? t("上传中…") : t("图片")}
              </Button>
              <Dictation
                disabled={busy}
                onText={(value) =>
                  setText((previous) => (previous + value).slice(0, 4000))
                }
              />
              <Button
                type="submit"
                className="ml-auto"
                disabled={
                  busy ||
                  uploading ||
                  filesUploading ||
                  (!text.trim() && !picture && !files.length)
                }
              >
                <ArrowUp aria-hidden="true" />
                {t("发送")}
              </Button>
            </>
          )}
        </div>
      </form>
    </section>
  )
}

// A picture she was sent; the file is deleted after a while, then only a note stays
const hasPicture = (message: CompanionMessage) =>
  !!(message.metadata as { imageId?: string } | null)?.imageId

function Picture({ id }: { id: string }) {
  const t = useT()

  const [gone, setGone] = useState(false)
  if (gone) return <span className="block text-xs opacity-70">{t("（图片已过期）")}</span>
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={`/api/companion/uploads/${id}`}
      alt={t("发送的图片")}
      loading="lazy"
      data-testid="sent-picture"
      onError={() => setGone(true)}
      className="mb-1 max-h-60 max-w-full rounded-lg"
    />
  )
}
