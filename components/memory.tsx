"use client"

// Note-list layout and add/forget interaction adapted from the pinned MIT upstream's MemoryPanel.
import { useEffect, useState } from "react"
import { formatDistanceToNowStrict } from "date-fns"
import { PlusIcon, XIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { translateMessage, useT } from "@/lib/i18n/client"

type Note = { id: string; content: string; createdAt: string }
export function MemoryPanel({ agentId }: { agentId: string }) {
  const t = useT()

  const [notes, setNotes] = useState<Note[] | null>(null)
  const [draft, setDraft] = useState(""),
    [saving, setSaving] = useState(false)
  const [error, setError] = useState(""),
    [refresh, setRefresh] = useState(0)
  useEffect(() => {
    let live = true
    void (async () => {
      try {
        const response = await fetch(`/api/agents/${agentId}/memory`, {
          cache: "no-store",
        })
        const result = await response.json()
        if (!response.ok) throw new Error(translateMessage(result.error))
        if (live) setNotes(result)
      } catch (cause) {
        if (live) setError(cause instanceof Error ? cause.message : String(cause))
      }
    })()
    return () => {
      live = false
    }
  }, [agentId, refresh])
  async function mutate(
    method: "POST" | "DELETE",
    body: { content: string } | { id: string }
  ) {
    setSaving(true)
    setError("")
    try {
      const response = await fetch(`/api/agents/${agentId}/memory`, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      })
      const result = await response.json()
      if (!response.ok) throw new Error(translateMessage(result.error))
      if (method === "POST") {
        setNotes((previous) => [result, ...previous!])
        setDraft("")
      } else setNotes((previous) => previous!.filter((note) => note.id !== result.id))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setSaving(false)
    }
  }
  return (
    <section className="card space-y-4" aria-labelledby="memory-heading">
      <div className="flex items-center justify-between gap-3">
        <h2 id="memory-heading" className="text-lg font-medium">
          {t("这个助手的工作规则")}
        </h2>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={saving}
          onClick={() => {
            setError("")
            setNotes(null)
            setRefresh((previous) => previous + 1)
          }}
        >
          {t("刷新")}
        </Button>
      </div>
      <p className="text-xs leading-5 text-muted-foreground">
        {t(
          "这个助手做任务时会遵守的习惯，例如报告格式或常用来源。密码请存到“账号与付款”。"
        )}
      </p>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault()
          void mutate("POST", { content: draft.trim() })
        }}
      >
        <input
          aria-label={t("新增规则")}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder={t("例如：周报默认使用三条中文要点")}
          maxLength={2000}
          className="min-w-0 flex-1 rounded border border-input px-3 py-2 text-sm focus-visible:outline-ring"
        />
        <Button
          type="submit"
          variant="outline"
          disabled={!draft.trim() || saving || notes === null}
          aria-label={t("保存规则")}
        >
          <PlusIcon />
          {t("保存")}
        </Button>
      </form>
      {notes === null ? (
        <p className="text-xs text-muted-foreground">{t("正在读取记忆…")}</p>
      ) : !notes.length ? (
        <p className="text-xs text-muted-foreground">
          {t("还没有规则。可以在这里添加，也可以在对话里让助手记住。")}
        </p>
      ) : (
        <ul className="divide-y">
          {notes.map((note) => (
            <li key={note.id} className="flex gap-3 py-3">
              <div className="min-w-0 flex-1">
                <p className="text-sm break-words whitespace-pre-wrap">{note.content}</p>
                <p className="mt-1 text-[10px] text-muted-foreground">
                  {formatDistanceToNowStrict(new Date(note.createdAt), {
                    addSuffix: true,
                  })}
                </p>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={saving}
                aria-label={t("忘记：{0}", note.content)}
                onClick={() => mutate("DELETE", { id: note.id })}
              >
                <XIcon />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
