"use client"

import { CorrectArtifact } from "@/components/correct-artifact"
import { useCallback, useEffect, useState } from "react"
import Link from "next/link"
import { ArrowUpRight, FileText, Paperclip } from "lucide-react"
import { TaskRequest, type PendingRequest } from "@/components/task-request"
import { UploadPicker } from "@/components/upload-picker"
import type { UploadReference } from "@/lib/uploads"
import { Composer } from "@/components/thread/composer"
import { translateMessage, useT } from "@/lib/i18n/client"

type TaskView = {
  id: string
  agentId: string
  attachments: UploadReference[]
  status: string
  canSupplement: boolean
  supplements: { seq: number; text: string; attachments?: UploadReference[] }[]
  requests: PendingRequest[]
  artifacts: { id: string; name: string }[]
}

export function CompanionTask({ taskId }: { taskId: string }) {
  const t = useT()

  const [task, setTask] = useState<TaskView | null>(null)
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const [attachments, setAttachments] = useState<UploadReference[]>([])
  const [uploading, setUploading] = useState(false)
  const ended = !!task && ["completed", "cancelled", "failed"].includes(task.status)
  const refresh = useCallback(async () => {
    const response = await fetch(`/api/tasks/${taskId}`, { cache: "no-store" })
    const result = await response.json()
    if (!response.ok) throw new Error(translateMessage(result.error))
    setTask(result)
    setError("")
  }, [taskId])
  useEffect(() => {
    if (ended) return
    let active = true
    const update = () =>
      refresh().catch((cause) => {
        if (active) setError(cause instanceof Error ? cause.message : String(cause))
      })
    void update()
    const timer = setInterval(() => {
      if (!document.hidden) void update()
    }, 3000)
    return () => {
      active = false
      clearInterval(timer)
    }
  }, [refresh, ended])
  async function post(url: string, payload: Record<string, unknown>) {
    setBusy(true)
    setError("")
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      })
      const result = await response.json()
      if (!response.ok) throw new Error(translateMessage(result.error))
      await refresh()
      return true
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
      return false
    } finally {
      setBusy(false)
    }
  }
  const active = task && !["completed", "cancelled", "failed"].includes(task.status)
  const labels: Record<string, string> = {
    queued: t("排队中"),
    running: t("正在处理"),
    waiting_user: t("等你回复"),
    verifying: t("核对中"),
    waiting_human: t("等你回复"),
    needs_review: t("需要复核"),
    completed: t("已完成"),
    cancelled: t("已停止"),
    failed: t("执行失败"),
  }
  const tone = !task
    ? "bg-muted text-faint"
    : task.status === "completed"
      ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
      : ["failed", "cancelled"].includes(task.status)
        ? "bg-destructive/10 text-destructive"
        : ["waiting_user", "waiting_human", "needs_review"].includes(task.status)
          ? "bg-amber-500/10 text-amber-700 dark:text-amber-300"
          : "bg-primary/10 text-primary"
  return (
    <section aria-label={t("聊天任务")} className="panel mt-3 space-y-3 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span
          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ${tone}`}
        >
          {active && <span className="size-1.5 animate-pulse rounded-full bg-current" />}
          {task ? t(labels[task.status] ?? task.status) : t("正在读取任务…")}
        </span>
        <Link
          className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-primary hover:bg-primary/10"
          href={`/?task=${encodeURIComponent(taskId)}`}
        >
          {t("查看任务")}
          <ArrowUpRight className="size-3.5" aria-hidden />
        </Link>
      </div>
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
      {task?.supplements.map((supplement) => (
        <p key={supplement.seq} className="text-xs whitespace-pre-wrap">
          {t("你的补充：{0}", supplement.text)}
          {supplement.attachments?.map((file) => (
            <a
              key={file.id}
              href={`/api/uploads/${file.id}`}
              className="block text-xs underline"
            >
              {file.name}
            </a>
          ))}
        </p>
      ))}
      {task?.requests
        .filter((request) => ["pending", "decided"].includes(request.status))
        .map((request) =>
          request.kind === "takeover" ? (
            <p key={request.id} className="text-sm">
              {String(request.payload.reason ?? t("需要你接管电脑"))}
              <Link
                className="ml-2 underline"
                href={`/?task=${encodeURIComponent(taskId)}`}
              >
                {t("前往接管")}
              </Link>
            </p>
          ) : (
            <TaskRequest
              key={request.id}
              request={request}
              busy={busy}
              onRespond={(decision, response) => {
                void post(`/api/task-requests/${request.id}/respond`, {
                  decision,
                  response,
                  payloadVersion: request.payloadVersion,
                })
              }}
            />
          )
        )}
      {!!task?.attachments.length && (
        <div className="flex flex-wrap gap-2">
          {task.attachments.map((file) => (
            <a
              key={file.id}
              href={`/api/uploads/${file.id}`}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border px-2 py-1 text-xs text-faint hover:text-foreground"
            >
              <Paperclip className="size-3.5" aria-hidden />
              {file.name}
            </a>
          ))}
        </div>
      )}
      {!!task?.artifacts.length && (
        <div className="space-y-1.5">
          <p className="text-xs text-faint">{t("成果文件")}</p>
          {task.artifacts.map((file) => (
            <div className="flex min-w-0 items-center" key={file.id}>
              <a
                className="flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-2 text-sm hover:border-primary/40"
                href={`/api/artifacts/${file.id}`}
              >
                <FileText className="size-4 shrink-0 text-primary" aria-hidden />
                <span className="truncate">{file.name}</span>
              </a>
              {task.status === "completed" && <CorrectArtifact file={file} />}
            </div>
          ))}
        </div>
      )}
      {active && task.canSupplement && (
        <Composer
          draftKey={`companion-task:${taskId}`}
          label={t("补充当前任务")}
          busy
          allowSupplement
          sending={busy || uploading}
          disabled={false}
          onStop={() => {
            void post(`/api/tasks/${taskId}/cancel`, {})
          }}
          onSend={async (text) => {
            try {
              const key = `personal-agent:supplement:${taskId}`
              const saved = sessionStorage.getItem(key)
              const previous = saved
                ? (JSON.parse(saved) as {
                    text: string
                    clientRequestId: string
                    attachmentIds?: string[]
                  })
                : null
              const payload =
                previous?.text === text &&
                JSON.stringify(previous.attachmentIds ?? []) ===
                  JSON.stringify(attachments.map((file) => file.id))
                  ? previous
                  : {
                      text,
                      clientRequestId: crypto.randomUUID(),
                      ...(attachments.length
                        ? { attachmentIds: attachments.map((file) => file.id) }
                        : {}),
                    }
              sessionStorage.setItem(key, JSON.stringify(payload))
              const sent = await post(`/api/tasks/${taskId}/supplements`, payload)
              if (sent) {
                sessionStorage.removeItem(key)
                setAttachments([])
              }
              return sent
            } catch (cause) {
              setError(cause instanceof Error ? cause.message : String(cause))
              return false
            }
          }}
        >
          <UploadPicker
            agentId={task.agentId}
            files={attachments}
            onChange={setAttachments}
            disabled={busy}
            onBusy={setUploading}
          />
        </Composer>
      )}
    </section>
  )
}
