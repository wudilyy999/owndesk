"use client"
import Link from "next/link"
import type { ObjectiveProposal } from "@/lib/companion/objectives"
import { describeObjectiveSchedule } from "@/lib/schedule"
// Companion page: chat, the companion's own days, notes it keeps about you, and settings.
// Chat-bubble and "life feed" ideas follow common companion apps (SillyTavern, AIRI); no code taken.
import { Dictation } from "@/components/dictation"
import { AppNavMenu } from "@/components/navigation"
import { useCallback, useEffect, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Room } from "@/components/companion-room"
import { UploadPicker } from "@/components/upload-picker"
import type { UploadReference } from "@/lib/uploads"
import { CompanionTask } from "@/components/companion-task"
import { Channels } from "@/components/companion-channels"
import { PushSettings, usePresence } from "@/components/companion-push"
import { cn } from "@/lib/utils"
import {
  ImprovementProposalCard,
  ImprovementReportCard,
} from "@/components/improvement-cards"
import type { Companion as CompanionRow, CompanionMessage } from "@/db/schema"
import type { TypingPace } from "@/lib/companion/pacing"

type View = CompanionRow & { name: string }
type Snapshot = {
  content: string
  status: "active" | "candidate"
  kind?: "note" | "summary"
  topic?: string | null
}
type Change = {
  id: string
  op: "add" | "update" | "delete"
  groupId: string | null
  origin: string
  actor: "model" | "user"
  before: Snapshot | null
  after: Snapshot | null
  reason: string | null
  sourceText: string | null
  createdAt: string
  undoneAt: string | null
}

type Note = {
  id: string
  content: string
  source: string
  status: "active" | "candidate"
  kind: "note" | "summary"
  topic: string | null
  summaryId: string | null
  createdAt: string
}
const tabs = [
  ["chat", "聊天"],
  ["life", "房间"],
  ["memory", "记忆"],
  ["channels", "聊天软件"],
  ["settings", "设置"],
] as const
type Tab = (typeof tabs)[number][0]

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    cache: "no-store",
    ...init,
    headers: { "Content-Type": "application/json", ...init?.headers },
  })
  const result = await response.json()
  if (!response.ok) throw new Error(result.error)
  return result
}
const send = (method: string, body: unknown) => ({ method, body: JSON.stringify(body) })
const when = (value: string | Date, zone: string) =>
  new Date(value).toLocaleString("zh-CN", {
    timeZone: zone,
    hour12: false,
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  })
const safeUrl = (value: string | null) =>
  value && /^https?:\/\//.test(value) ? value : null

export function Companion() {
  const [tab, setTab] = useState<Tab>("chat")
  const [view, setView] = useState<View | null>(null)
  const [error, setError] = useState("")
  const load = useCallback(async () => {
    try {
      setView(await api<View>("/api/companion"))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    }
  }, [])
  useEffect(() => {
    void load()
  }, [load])
  // Tells the server this page is being looked at, so notifications stay quiet meanwhile
  usePresence()
  return (
    <main className="mx-auto flex h-dvh max-w-3xl flex-col px-4 py-4">
      <header className="flex flex-col gap-2 pb-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 space-y-1">
          <h1 className="min-w-0 truncate text-lg font-medium">
            {view?.name ?? "与助手对话"}
          </h1>
          <div className="flex items-center gap-3 whitespace-nowrap">
            <Link className="text-xs underline" href="/library">
              资料与跟进
            </Link>
            <Link className="text-xs underline" href="/tasks">
              任务记录
            </Link>
            <AppNavMenu />
          </div>
        </div>
        <nav className="-mx-1 flex [scrollbar-width:none] gap-1 overflow-x-auto px-1 pb-0.5 [&>button]:shrink-0 [&>button]:whitespace-nowrap">
          {tabs.map(([id, label]) => (
            <Button
              key={id}
              size="sm"
              variant={tab === id ? "secondary" : "ghost"}
              onClick={() => setTab(id)}
            >
              {label}
            </Button>
          ))}
        </nav>
      </header>
      {error && (
        <p className="pb-2 text-sm text-destructive">
          {error === "Create an agent first" ? (
            <Link href="/settings" className="underline">
              先创建一个助手，开始对话
            </Link>
          ) : (
            error
          )}
        </p>
      )}
      {view && tab === "chat" && (
        <Chat agentId={view.agentId} zone={view.timeZone} pace={view.typingPace} />
      )}
      {view && tab === "life" && <Room agentId={view.agentId} zone={view.timeZone} />}
      {view && tab === "memory" && <Notes zone={view.timeZone} />}
      {view && tab === "channels" && <Channels />}
      {view && tab === "settings" && <SettingsForm view={view} onSaved={setView} />}
    </main>
  )
}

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
    if (!ok) throw new Error("复制失败")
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
    fullAccessChildren?: boolean
  ) => void
  onObjective: (id: string, action: "confirm" | "cancel") => void
  onImprovement: () => void
  onMemory: (memoryId: string, action: "accept" | "dismiss") => void
  actions?: React.ReactNode
}) {
  const [fullAccessChildren, setFullAccessChildren] = useState(false)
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
    libraryEntryId?: string
    followupSourceId?: string
    taskId?: string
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
          "max-w-[80%] rounded-2xl px-3 py-2 text-sm break-words whitespace-pre-wrap",
          mine ? "bg-primary text-primary-foreground" : "bg-elevated"
        )}
      >
        {message.kind === "errand_proposal" ? (
          <div className="space-y-2">
            <p className="text-xs text-faint">要我去电脑上办这件事吗？</p>
            <p>{meta.goal}</p>
            {meta.status === "pending" ? (
              <div className="space-y-2">
                <label className="flex items-center gap-2 text-xs">
                  <input
                    type="checkbox"
                    checked={fullAccessChildren}
                    onChange={(e) => setFullAccessChildren(e.target.checked)}
                  />
                  允许子代理使用本次任务的全部工作站权限
                </label>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    onClick={() => onAnswer(message.id, "confirm", fullAccessChildren)}
                  >
                    确认，去办
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => onAnswer(message.id, "cancel")}
                  >
                    不用了
                  </Button>
                </div>
              </div>
            ) : (
              <p className="text-xs text-faint">
                {meta.status === "cancelled" ? "已取消" : "已确认"}
              </p>
            )}
          </div>
        ) : message.kind === "objective_proposal" && meta.proposal ? (
          <div className="space-y-2" data-testid="objective-proposal">
            <p className="text-xs text-faint">要我长期去做这件事吗？</p>
            <p className="font-medium">{meta.proposal.title}</p>
            <p>{meta.proposal.objective}</p>
            <p className="text-xs">
              {describeObjectiveSchedule(meta.proposal.schedulePlan)}
            </p>
            {meta.proposal.doneCriteria && (
              <p className="text-xs">完成标准：{meta.proposal.doneCriteria}</p>
            )}
            <p className="text-xs text-faint">
              {[
                meta.proposal.budget.maxCostMicros !== undefined &&
                  `花费上限 $${(meta.proposal.budget.maxCostMicros / 1_000_000).toFixed(2)}`,
                meta.proposal.budget.maxRounds !== undefined &&
                  `最多 ${meta.proposal.budget.maxRounds} 轮`,
                meta.proposal.budget.deadlineAt &&
                  `截止 ${when(new Date(meta.proposal.budget.deadlineAt), zone)}`,
                meta.proposal.completionContract.requireHumanReview && "完成时需要你确认",
              ]
                .filter(Boolean)
                .join(" · ") || "没有上限（每月预算照常生效）"}
            </p>
            {meta.status === "pending" ? (
              <div className="flex gap-2">
                <Button size="sm" onClick={() => onObjective(message.id, "confirm")}>
                  确认，开始
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => onObjective(message.id, "cancel")}
                >
                  不用了
                </Button>
              </div>
            ) : (
              <p className="text-xs text-faint">
                {meta.status === "cancelled" ? (
                  "已取消"
                ) : (
                  <a href="/objectives" className="underline underline-offset-4">
                    已开始，到长期目标页查看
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
            <p className="text-xs text-faint">我想把这件事记下来，可以吗？</p>
            <p>{message.content}</p>
            {meta.status === "pending" ? (
              <div className="flex gap-2">
                <Button size="sm" onClick={() => onMemory(meta.memoryId!, "accept")}>
                  记住
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => onMemory(meta.memoryId!, "dismiss")}
                >
                  不用记
                </Button>
              </div>
            ) : (
              <p className="text-xs text-faint">
                {meta.status === "accepted" ? "已记住" : "没有记"}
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
                核对原话并加入跟进
              </a>
            )}
            {message.kind === "objective_update" && meta.libraryEntryId && (
              <a
                className="block underline"
                href={"/library?entry=" + encodeURIComponent(meta.libraryEntryId)}
              >
                查看跟进事项
              </a>
            )}
            {meta.hasImage && meta.activityId && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={`/api/companion/images/${meta.activityId}`}
                alt="页面截图"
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

function Chat({
  agentId,
  zone,
  pace,
}: {
  agentId: string
  zone: string
  pace: TypingPace
}) {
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
  async function run(body: unknown) {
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
        throw new Error((await response.json()).error ?? "发送失败")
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
          } else if (name === "error") throw new Error(data.error)
        }
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
      // A failed redo puts the old answer back; the server has already restored it
      running.current = false
      await refresh()
    } finally {
      running.current = false
      setStreaming("")
      setTyping(false)
      setBusy(false)
    }
  }

  async function submit() {
    const value = text.trim()
    if ((!value && !picture && !files.length) || busy || uploading || filesUploading)
      return
    const imageId = picture?.id
    setText("")
    setPicture(null)
    const attachmentIds = files.map((file) => file.id)
    setFiles([])
    await run({
      text: value,
      imageId,
      ...(attachmentIds.length ? { attachmentIds } : {}),
    })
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
      if (!response.ok) throw new Error(result.error)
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
    fullAccessChildren = false
  ) {
    try {
      await api(
        `/api/companion/errands/${id}`,
        send("POST", {
          action,
          ...(fullAccessChildren ? { fullAccessChildren: true } : {}),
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
        className="flex-1 space-y-2 overflow-y-auto rounded-2xl border border-border bg-surface p-4"
        data-testid="chat-log"
      >
        {messages.length === 0 && !busy && (
          <p className="text-center text-sm text-faint">说点什么吧</p>
        )}
        {messages.map((message) => {
          const plain = message.kind === "chat"
          const mine = message.role === "user"
          const isEditing = editing?.id === message.id
          return isEditing ? (
            <div key={message.id} className="flex flex-col items-end gap-1">
              <Textarea
                aria-label="编辑消息"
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
                  保存并重发
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setEditing(null)}>
                  取消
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
                      {copied === message.id ? "已复制" : "复制"}
                    </button>
                    <a
                      className={actionButton}
                      href={"/library?source=chat&id=" + encodeURIComponent(message.id)}
                    >
                      记到资料库
                    </a>
                    {mine && redoable && message.id === userRow?.id && (
                      <button
                        type="button"
                        className={actionButton}
                        onClick={() =>
                          setEditing({ id: message.id, text: message.content })
                        }
                      >
                        编辑
                      </button>
                    )}
                    {!mine && lastReply?.id === message.id && redone < 3 && (
                      <button
                        type="button"
                        className={actionButton}
                        onClick={() => void run({ redo: "regenerate" })}
                      >
                        重说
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
                      重说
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
              aria-label="正在输入"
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
            alt="要发送的图片"
            className="h-14 w-14 rounded-lg border border-border object-cover"
          />
          <Button size="sm" variant="ghost" onClick={() => setPicture(null)}>
            去掉
          </Button>
        </div>
      )}
      <UploadPicker
        agentId={agentId}
        files={files}
        onChange={setFiles}
        disabled={busy}
        onBusy={setFilesUploading}
      />
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault()
          void submit()
        }}
      >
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
          variant="secondary"
          aria-label="发图片"
          title="发图片（JPEG、PNG、WebP、GIF，最大 10 MB）"
          disabled={busy || uploading}
          onClick={() => picker.current?.click()}
        >
          {uploading ? "…" : "＋"}
        </Button>
        <Dictation
          disabled={busy}
          onText={(value) => setText((previous) => (previous + value).slice(0, 4000))}
        />
        <Input
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder="发消息"
          disabled={busy}
          maxLength={4000}
        />
        <Button
          type="submit"
          disabled={
            busy ||
            uploading ||
            filesUploading ||
            (!text.trim() && !picture && !files.length)
          }
        >
          发送
        </Button>
      </form>
    </section>
  )
}

// A picture she was sent; the file is deleted after a while, then only a note stays
const hasPicture = (message: CompanionMessage) =>
  !!(message.metadata as { imageId?: string } | null)?.imageId

function Picture({ id }: { id: string }) {
  const [gone, setGone] = useState(false)
  if (gone) return <span className="block text-xs opacity-70">（图片已过期）</span>
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={`/api/companion/uploads/${id}`}
      alt="发送的图片"
      loading="lazy"
      data-testid="sent-picture"
      onError={() => setGone(true)}
      className="mb-1 max-h-60 max-w-full rounded-lg"
    />
  )
}

function Notes({ zone }: { zone: string }) {
  const [notes, setNotes] = useState<Note[] | null>(null)
  const [changes, setChanges] = useState<Change[]>([])
  const [draft, setDraft] = useState(""),
    [editing, setEditing] = useState<{ id: string; content: string } | null>(null),
    [error, setError] = useState(""),
    [organizing, setOrganizing] = useState(false),
    [organized, setOrganized] = useState("")
  const run = async <T,>(task: () => Promise<T>) => {
    setError("")
    try {
      return await task()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    }
  }
  const load = useCallback(
    () =>
      run(async () => {
        setNotes(await api<Note[]>("/api/companion/memories"))
        setChanges(await api<Change[]>("/api/companion/memories/changes"))
      }),
    []
  )
  useEffect(() => {
    void load()
  }, [load])
  return (
    <section className="min-h-0 flex-1 space-y-3 overflow-y-auto">
      <p className="text-xs text-faint">
        这些是她记住的关于你的事，会在聊天时用到。你可以随时改或删；删掉就是真的删除。
        之前的聊天记录里说过的话不会因此消失。
      </p>
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault()
          void run(async () => {
            await api("/api/companion/memories", send("POST", { content: draft }))
            setDraft("")
            await load()
          })
        }}
      >
        <Input
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder="让她记住一件事"
          maxLength={500}
        />
        <Button type="submit" disabled={!draft.trim()}>
          添加
        </Button>
      </form>
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs text-faint">
          她会自己定期把零碎的记忆整理成“关于你”的主题，你也可以现在让她整理。
        </p>
        <Button
          size="sm"
          variant="secondary"
          data-testid="organize"
          disabled={organizing}
          onClick={() => {
            setOrganizing(true)
            setOrganized("")
            void run(async () => {
              const result = await api<{ changes: number; failedPages: number }>(
                "/api/companion/memories/organize",
                send("POST", {})
              )
              setOrganized(
                result.changes
                  ? `整理好了，动了 ${result.changes} 处，可以在下面“她改过什么”里撤销。`
                  : result.failedPages
                    ? "这次没整理成，什么都没动，稍后再试。"
                    : "现在这样挺清楚的，没有要动的。"
              )
              await load()
            }).finally(() => setOrganizing(false))
          }}
        >
          {organizing ? "整理中…" : "整理一下"}
        </Button>
      </div>
      {organized && <p className="text-xs text-faint">{organized}</p>}
      {error && <p className="text-sm text-destructive">{error}</p>}
      {notes?.some((note) => note.kind === "summary") && (
        <h2 className="pt-1 text-xs font-medium text-faint">关于你</h2>
      )}
      {notes
        ?.filter((note) => note.kind === "summary")
        .map((note) => (
          <article
            key={note.id}
            data-testid="summary"
            className="flex items-start justify-between gap-2 rounded-xl border border-border bg-surface p-3 text-sm"
          >
            {editing?.id === note.id ? (
              <Input
                value={editing.content}
                onChange={(event) =>
                  setEditing({ id: note.id, content: event.target.value })
                }
                maxLength={1500}
              />
            ) : (
              <div>
                <p className="font-medium">{note.topic}</p>
                <p>{note.content}</p>
                <p className="text-xs text-faint">
                  {notes.filter((item) => item.summaryId === note.id).length} 条细节 ·{" "}
                  {when(note.createdAt, zone)}
                </p>
              </div>
            )}
            <div className="flex shrink-0 gap-1">
              {editing?.id === note.id ? (
                <Button
                  size="sm"
                  onClick={() =>
                    void run(async () => {
                      await api(
                        `/api/companion/memories/${note.id}`,
                        send("PATCH", { content: editing.content })
                      )
                      setEditing(null)
                      await load()
                    })
                  }
                >
                  保存
                </Button>
              ) : (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setEditing({ id: note.id, content: note.content })}
                >
                  编辑
                </Button>
              )}
              <Button
                size="sm"
                variant="ghost"
                onClick={() =>
                  void run(async () => {
                    await api(`/api/companion/memories/${note.id}`, { method: "DELETE" })
                    await load()
                  })
                }
              >
                删除
              </Button>
            </div>
          </article>
        ))}
      {notes?.some((note) => note.status === "candidate") && (
        <h2 className="pt-1 text-xs font-medium text-faint">
          等你确认（确认前她不会用）
        </h2>
      )}
      {notes
        ?.filter((note) => note.status === "candidate")
        .map((note) => (
          <article
            key={note.id}
            className="flex items-start justify-between gap-2 rounded-xl border border-dashed border-border bg-surface p-3 text-sm"
          >
            <p>{note.content}</p>
            <div className="flex shrink-0 gap-1">
              {(["accept", "dismiss"] as const).map((action) => (
                <Button
                  key={action}
                  size="sm"
                  variant={action === "accept" ? "secondary" : "ghost"}
                  onClick={() =>
                    void run(async () => {
                      await api(
                        `/api/companion/memories/${note.id}/review`,
                        send("POST", { action })
                      )
                      await load()
                    })
                  }
                >
                  {action === "accept" ? "记住" : "不用记"}
                </Button>
              ))}
            </div>
          </article>
        ))}
      {notes?.some((note) => note.kind === "note" && note.status === "active") && (
        <h2 className="pt-1 text-xs font-medium text-faint">细节</h2>
      )}
      {notes
        ?.filter((note) => note.kind === "note" && note.status === "active")
        .map((note) => (
          <article
            key={note.id}
            className="flex items-start justify-between gap-2 rounded-xl border border-border bg-surface p-3 text-sm"
          >
            {editing?.id === note.id ? (
              <Input
                value={editing.content}
                onChange={(event) =>
                  setEditing({ id: note.id, content: event.target.value })
                }
                maxLength={500}
              />
            ) : (
              <div>
                <p>{note.content}</p>
                <p className="text-xs text-faint">
                  {note.source === "agent" ? "她记的" : "你加的"} ·{" "}
                  {when(note.createdAt, zone)}
                  {note.summaryId &&
                    ` · 归在“${notes.find((item) => item.id === note.summaryId)?.topic ?? ""}”`}
                </p>
              </div>
            )}
            <div className="flex shrink-0 gap-1">
              {editing?.id === note.id ? (
                <Button
                  size="sm"
                  onClick={() =>
                    void run(async () => {
                      await api(
                        `/api/companion/memories/${note.id}`,
                        send("PATCH", { content: editing.content })
                      )
                      setEditing(null)
                      await load()
                    })
                  }
                >
                  保存
                </Button>
              ) : (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setEditing({ id: note.id, content: note.content })}
                >
                  编辑
                </Button>
              )}
              <Button
                size="sm"
                variant="ghost"
                onClick={() =>
                  void run(async () => {
                    await api(`/api/companion/memories/${note.id}`, { method: "DELETE" })
                    await load()
                  })
                }
              >
                删除
              </Button>
            </div>
          </article>
        ))}
      {notes?.length === 0 && <p className="text-sm text-faint">还没有记下什么。</p>}
      <ChangeLog
        changes={changes}
        zone={zone}
        onUndo={(id) =>
          void run(async () => {
            await api(`/api/companion/memories/changes/${id}`, send("POST", {}))
            await load()
          })
        }
      />
    </section>
  )
}

const OPS = { add: "新记", update: "改", delete: "删" } as const
const SUMMARY_OPS = { add: "写了总结", update: "改了总结", delete: "删了总结" } as const

const isSummary = (change: Change) => (change.after ?? change.before)?.kind === "summary"

// Changes made together (one merge, one tidy-up) show as one card
function groupChanges(changes: Change[]) {
  const groups: Change[][] = []
  const byId = new Map<string, Change[]>()
  for (const change of changes) {
    const known = change.groupId ? byId.get(change.groupId) : undefined
    if (known) known.push(change)
    else {
      const group = [change]
      groups.push(group)
      if (change.groupId) byId.set(change.groupId, group)
    }
  }
  return groups
}

function ChangeLog({
  changes,
  zone,
  onUndo,
}: {
  changes: Change[]
  zone: string
  onUndo: (id: string) => void
}) {
  if (!changes.length) return null
  return (
    <div className="space-y-2 pt-2" data-testid="change-log">
      <h2 className="text-xs font-medium text-faint">她改过什么</h2>
      <p className="text-xs text-faint">
        她自己记、改、删、整理的笔记都会留在这里，点“撤销”就能恢复成改之前的样子。一次整理或合并的改动会一起撤销。
      </p>
      {groupChanges(changes).map((group) => {
        const change = group[0]
        const undone = group.every((item) => item.undoneAt)
        return (
          <article
            key={change.id}
            data-testid="change-row"
            data-op={change.op}
            data-actor={change.actor}
            data-size={group.length}
            data-origin={change.origin}
            className={cn(
              "space-y-1 rounded-xl border border-border bg-surface p-3 text-sm",
              undone && "opacity-60"
            )}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="space-y-2">
                <p className="text-xs text-faint">
                  {change.actor === "model" ? "她" : "你"}
                  {change.origin === "organize"
                    ? `整理了记忆（${group.length} 处）`
                    : group.length > 1
                      ? `一次改了 ${group.length} 处`
                      : (isSummary(change) ? SUMMARY_OPS : OPS)[change.op]}{" "}
                  · {when(change.createdAt, zone)}
                </p>
                {group.map((item) => (
                  <div key={item.id} className="space-y-1">
                    {group.length > 1 && (
                      <p className="text-xs text-faint">
                        {(isSummary(item) ? SUMMARY_OPS : OPS)[item.op]}
                        {isSummary(item) && (item.after ?? item.before)?.topic
                          ? `：${(item.after ?? item.before)?.topic}`
                          : ""}
                      </p>
                    )}
                    {item.before && (
                      <p
                        className={item.op === "update" ? "line-through opacity-70" : ""}
                      >
                        {item.before.content}
                      </p>
                    )}
                    {item.after && (
                      <p>
                        {item.op === "update" ? "→ " : ""}
                        {item.after.content}
                      </p>
                    )}
                    {item.reason && (
                      <p className="text-xs text-faint">原因：{item.reason}</p>
                    )}
                  </div>
                ))}
              </div>
              {undone ? (
                <span className="shrink-0 text-xs text-faint">已撤销</span>
              ) : (
                <Button
                  size="sm"
                  variant="secondary"
                  className="shrink-0"
                  onClick={() => onUndo(change.id)}
                >
                  撤销
                </Button>
              )}
            </div>
          </article>
        )
      })}
    </div>
  )
}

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
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Input
        type="time"
        className="w-28"
        value={block.start}
        onChange={(event) => onChange({ ...block, start: event.target.value })}
      />
      <span className="text-xs text-faint">到</span>
      <Input
        type="time"
        className="w-28"
        value={block.end}
        onChange={(event) => onChange({ ...block, end: event.target.value })}
      />
      {labeled && (
        <Input
          className="w-32"
          placeholder="在做什么"
          maxLength={40}
          value={block.label ?? ""}
          onChange={(event) => onChange({ ...block, label: event.target.value })}
        />
      )}
      {onRemove && (
        <Button type="button" size="sm" variant="ghost" onClick={onRemove}>
          删除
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
  return (
    <fieldset className="space-y-2 rounded-xl border border-border p-3">
      <legend className="px-1 text-sm">她的作息（按她的时区）</legend>
      <p className="text-xs text-faint">
        睡觉、午休和外出时，她仍会回复你，但回得短、带着状态；不会自己上网，也不会主动发消息。
      </p>
      <p className="text-xs">睡觉</p>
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
        午休
      </label>
      {rhythm.nap && (
        <BlockRow block={rhythm.nap} onChange={(nap) => onChange({ ...rhythm, nap })} />
      )}
      <p className="text-xs">外出（上班、通勤等，最多 6 段）</p>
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
              away: [...rhythm.away, { start: "09:00", end: "12:00", label: "上班" }],
            })
          }
        >
          添加外出时段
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

function SettingsForm({ view, onSaved }: { view: View; onSaved: (view: View) => void }) {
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
      setMessage("已保存")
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
        名字
        <Input
          value={form.name}
          maxLength={40}
          onChange={(event) => set("name", event.target.value)}
        />
      </label>
      {personaFields.map(([key, label]) => (
        <label key={key} className={field}>
          {label}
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
        <legend>关系</legend>
        <div className="flex gap-2">
          {(["friend", "partner"] as const).map((mode) => (
            <Button
              key={mode}
              type="button"
              size="sm"
              variant={form.mode === mode ? "secondary" : "ghost"}
              onClick={() => set("mode", mode)}
            >
              {mode === "friend" ? "朋友" : "恋人"}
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
            我确认自己已年满 18 岁
          </label>
        )}
      </fieldset>
      <label className={field}>
        时区
        <Input
          value={form.timeZone}
          onChange={(event) => set("timeZone", event.target.value)}
        />
      </label>
      <label className={field}>
        打字节奏
        <select
          aria-label="打字节奏"
          value={form.typingPace}
          onChange={(event) => set("typingPace", event.target.value as TypingPace)}
          className="h-9 w-full rounded-md border border-border bg-surface px-2 text-sm"
        >
          <option value="natural">自然（像真人一样一条一条发）</option>
          <option value="fast">快（间隔短一些）</option>
          <option value="off">关闭（一次全部显示）</option>
        </select>
      </label>
      <RhythmFields rhythm={form.rhythm} onChange={(rhythm) => set("rhythm", rhythm)} />
      <fieldset className="space-y-2 rounded-xl border border-border p-3">
        <legend className="px-1 text-sm">她自己的生活</legend>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={form.lifeEnabled}
            onChange={(event) => set("lifeEnabled", event.target.checked)}
          />
          允许她每天自己上网、读东西、写日记（会用到模型额度）
        </label>
        <label className={field}>
          每天几点开始（最多 4 个，逗号分隔，如 10:30, 20:30）
          <Input value={times} onChange={(event) => setTimes(event.target.value)} />
        </label>
        <label className={field}>
          每天费用上限（美元，最高 5）
          <Input
            type="number"
            min={0}
            max={5}
            step={0.05}
            value={form.lifeDailyBudgetMicros / 1e6}
            onChange={(event) =>
              set("lifeDailyBudgetMicros", Math.round(Number(event.target.value) * 1e6))
            }
          />
        </label>
        <label className={field}>
          每次最多步数（5–60）
          <Input
            type="number"
            min={5}
            max={60}
            value={form.lifeSessionMaxSteps}
            onChange={(event) => set("lifeSessionMaxSteps", Number(event.target.value))}
          />
        </label>
        <p className="text-xs text-faint">
          模型要先在“用量与预算”里设好价格，否则不会开始。
        </p>
      </fieldset>
      <fieldset className="space-y-2 rounded-xl border border-border p-3">
        <legend className="px-1 text-sm">主动分享</legend>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={form.sharesPaused}
            onChange={(event) => set("sharesPaused", event.target.checked)}
          />
          暂停分享
        </label>
        <label className={field}>
          每天最多几条（0–5）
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
            免打扰开始
            <Input
              value={form.quietStart}
              onChange={(event) => set("quietStart", event.target.value)}
            />
          </label>
          <label className={field}>
            免打扰结束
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
      <Button onClick={() => void save()}>保存</Button>
    </section>
  )
}
