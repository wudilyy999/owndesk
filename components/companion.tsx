"use client"
// The home screen: talk to the assistant. Everyday questions, computer tasks, long-term goals
// and self-improvement requests all start here; the assistant asks before acting.
import { useCallback, useEffect, useState } from "react"
import Link from "next/link"
import { Coffee } from "lucide-react"
import { Chat } from "@/components/companion/chat"
import { api, type View } from "@/components/companion/shared"
import { usePresence } from "@/components/companion-push"

export function Companion() {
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
    <main className="mx-auto flex h-full max-w-3xl flex-col px-4 py-4 sm:px-6">
      <header className="flex items-center justify-between gap-3 pb-3">
        <h1 className="min-w-0 truncate font-sans text-sm font-medium text-muted-foreground">
          {view?.name ?? "对话"}
        </h1>
        <Link
          href="/room"
          className="inline-flex shrink-0 items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
        >
          <Coffee className="size-4" aria-hidden="true" />
          看看她在做什么
        </Link>
      </header>
      {error && (
        <p className="pb-2 text-sm text-destructive">
          {error === "Create an agent first" ? (
            <Link href="/settings" className="underline">
              先在设置里连接模型并创建一个助手
            </Link>
          ) : (
            error
          )}
        </p>
      )}
      {view && (
        <Chat agentId={view.agentId} zone={view.timeZone} pace={view.typingPace} />
      )}
    </main>
  )
}
