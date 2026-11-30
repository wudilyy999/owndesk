"use client"
// Everything the assistant remembers about you, with a change log you can undo.
import { useCallback, useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { cn } from "@/lib/utils"
import { api, send, when, type Change, type Note } from "./shared"
import { useT } from "@/lib/i18n/client"
export function Notes({ zone }: { zone: string }) {
  const t = useT()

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
        {t("删除的记忆不会再被用到，聊天记录本身不受影响。")}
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
          placeholder={t("让它记住一件事")}
          maxLength={500}
        />
        <Button type="submit" disabled={!draft.trim()}>
          {t("添加")}
        </Button>
      </form>
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs text-faint">
          {t("助手会定期把零碎的记忆整理成“关于你”的主题，你也可以现在整理。")}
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
                  ? t(
                      "整理好了，动了 {0} 处，可以在下面“助手的改动”里撤销。",
                      result.changes
                    )
                  : result.failedPages
                    ? t("这次没整理成，什么都没动，稍后再试。")
                    : t("现在这样挺清楚的，没有要动的。")
              )
              await load()
            }).finally(() => setOrganizing(false))
          }}
        >
          {organizing ? t("整理中…") : t("整理一下")}
        </Button>
      </div>
      {organized && <p className="text-xs text-faint">{organized}</p>}
      {error && <p className="text-sm text-destructive">{error}</p>}
      {notes?.some((note) => note.kind === "summary") && (
        <h2 className="pt-1 text-xs font-medium text-faint">{t("关于你")}</h2>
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
                  {t(
                    "{0} 条细节 · {1}",
                    notes.filter((item) => item.summaryId === note.id).length,
                    when(note.createdAt, zone)
                  )}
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
                  {t("保存")}
                </Button>
              ) : (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setEditing({ id: note.id, content: note.content })}
                >
                  {t("编辑")}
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
                {t("删除")}
              </Button>
            </div>
          </article>
        ))}
      {notes?.some((note) => note.status === "candidate") && (
        <h2 className="pt-1 text-xs font-medium text-faint">
          {t("等你确认（确认前它不会用）")}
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
                  {action === "accept" ? t("记住") : t("不用记")}
                </Button>
              ))}
            </div>
          </article>
        ))}
      {notes?.some((note) => note.kind === "note" && note.status === "active") && (
        <h2 className="pt-1 text-xs font-medium text-faint">{t("细节")}</h2>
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
                  {note.source === "agent" ? t("助手记的") : t("你加的")} ·{" "}
                  {when(note.createdAt, zone)}
                  {note.summaryId &&
                    t(
                      " · 归在“{0}”",
                      notes.find((item) => item.id === note.summaryId)?.topic ?? ""
                    )}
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
                  {t("保存")}
                </Button>
              ) : (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setEditing({ id: note.id, content: note.content })}
                >
                  {t("编辑")}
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
                {t("删除")}
              </Button>
            </div>
          </article>
        ))}
      {notes?.length === 0 && (
        <p className="text-sm text-faint">{t("还没有记下什么。")}</p>
      )}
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
  const t = useT()

  if (!changes.length) return null
  return (
    <div className="space-y-2 pt-2" data-testid="change-log">
      <h2 className="text-xs font-medium text-faint">{t("助手的改动")}</h2>
      <p className="text-xs text-faint">
        {t(
          "助手自己记、改、删、整理的笔记都会留在这里，点“撤销”就能恢复成改之前的样子。一次整理或合并的改动会一起撤销。"
        )}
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
                  {change.actor === "model" ? t("助手") : t("你")}
                  {change.origin === "organize"
                    ? t("整理了记忆（{0} 处）", group.length)
                    : group.length > 1
                      ? t("一次改了 {0} 处", group.length)
                      : t((isSummary(change) ? SUMMARY_OPS : OPS)[change.op])}{" "}
                  · {when(change.createdAt, zone)}
                </p>
                {group.map((item) => (
                  <div key={item.id} className="space-y-1">
                    {group.length > 1 && (
                      <p className="text-xs text-faint">
                        {t((isSummary(item) ? SUMMARY_OPS : OPS)[item.op])}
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
                      <p className="text-xs text-faint">{t("原因：{0}", item.reason)}</p>
                    )}
                  </div>
                ))}
              </div>
              {undone ? (
                <span className="shrink-0 text-xs text-faint">{t("已撤销")}</span>
              ) : (
                <Button
                  size="sm"
                  variant="secondary"
                  className="shrink-0"
                  onClick={() => onUndo(change.id)}
                >
                  {t("撤销")}
                </Button>
              )}
            </div>
          </article>
        )
      })}
    </div>
  )
}
