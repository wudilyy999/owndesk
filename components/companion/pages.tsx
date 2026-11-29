"use client"
import Link from "next/link"
import { PageLayout } from "@/components/page-header"
import { Room } from "@/components/companion-room"
import { Notes } from "@/components/companion/memory-notes"
import { useCompanionView } from "@/components/companion/use-view"

function Missing({ error }: { error: string }) {
  return error === "Create an agent first" ? (
    <Link href="/settings" className="text-sm underline">
      先在设置里连接模型并创建一个助手
    </Link>
  ) : (
    <p className="text-sm text-destructive">{error}</p>
  )
}

export function RoomPage() {
  const { view, error } = useCompanionView()
  return (
    <PageLayout
      title="她的房间"
      description="助手空闲时读过的东西、写的日记和收藏。也可以看一眼她现在的屏幕。"
    >
      {error && <Missing error={error} />}
      {view && <Room agentId={view.agentId} zone={view.timeZone} />}
    </PageLayout>
  )
}

export function MemoryPage() {
  const { view, error } = useCompanionView()
  return (
    <PageLayout
      title="记忆"
      description="助手记住的关于你的事。聊天和任务都会用到，你可以随时修改、删除或撤销她的改动。"
    >
      {error && <Missing error={error} />}
      {view && <Notes zone={view.timeZone} />}
    </PageLayout>
  )
}
