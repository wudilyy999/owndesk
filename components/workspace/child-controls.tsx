"use client"
import { useState } from "react"
import { Button } from "@/components/ui/button"
export function ChildControls({
  lab,
  id,
  task,
  active,
  running,
  complete,
  send,
}: {
  lab: boolean
  id: string
  task: string
  active: boolean
  running: boolean
  complete: boolean
  send: (url: string, body: Record<string, unknown>) => Promise<void>
}) {
  const [text, setText] = useState(""),
    [request, setRequest] = useState<{ key: string; id: string } | null>(null),
    [busy, setBusy] = useState(false)
  async function act(action: string) {
    const key = JSON.stringify([action, id, text])
    const requestId = request?.key === key ? request.id : crypto.randomUUID()
    setRequest({ key, id: requestId })
    setBusy(true)
    try {
      await send(`/api/tasks/${encodeURIComponent(task)}/children`, {
        action,
        id,
        text,
        requestId,
      })
    } finally {
      setBusy(false)
    }
  }
  if (!active || (lab && !running)) return null
  return (
    <div className="space-y-1">
      <textarea
        aria-label="给这个子助手的要求"
        value={text}
        maxLength={1800}
        onChange={(e) => setText(e.target.value)}
      />
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          disabled={busy || !text.trim()}
          onClick={() => void act("guide")}
        >
          继续指导
        </Button>
        {!lab && (
          <Button
            size="sm"
            disabled={busy || !text.trim()}
            onClick={() => void act("fork")}
          >
            从这轮分叉
          </Button>
        )}
        {running && (
          <Button size="sm" disabled={busy} onClick={() => void act("cancel")}>
            停止此子助手
          </Button>
        )}
        {complete && (
          <Button size="sm" disabled={busy} onClick={() => void act("select")}>
            让主助手采用此报告
          </Button>
        )}
      </div>
    </div>
  )
}
