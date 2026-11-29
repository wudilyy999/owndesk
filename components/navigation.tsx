"use client"

import { useState, type ReactNode } from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import {
  BookOpen,
  Brain,
  CalendarClock,
  ChartNoAxesCombined,
  GitBranch,
  Goal,
  Library,
  ListChecks,
  LogOut,
  MenuIcon,
  MessageCircle,
  Settings,
  Sparkles,
  Workflow,
} from "lucide-react"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog"

type NavItem = { href: string; label: string; icon: typeof MessageCircle }

export const NAV_GROUPS: { title?: string; items: NavItem[] }[] = [
  {
    items: [
      { href: "/", label: "对话", icon: MessageCircle },
      { href: "/tasks", label: "任务", icon: ListChecks },
    ],
  },
  {
    title: "自动化",
    items: [
      { href: "/routines", label: "定时任务", icon: CalendarClock },
      { href: "/objectives", label: "长期目标", icon: Goal },
    ],
  },
  {
    title: "资料",
    items: [
      { href: "/library", label: "资料库", icon: Library },
      { href: "/memory", label: "记忆", icon: Brain },
      { href: "/manuals", label: "操作手册", icon: BookOpen },
      { href: "/workflows", label: "电脑流程", icon: Workflow },
    ],
  },
  {
    title: "改进",
    items: [
      { href: "/improvements", label: "自我改进", icon: Sparkles },
      { href: "/versions", label: "版本", icon: GitBranch },
    ],
  },
]

const FOOTER_ITEMS: NavItem[] = [
  { href: "/usage", label: "用量与预算", icon: ChartNoAxesCombined },
  { href: "/settings", label: "设置", icon: Settings },
]

function isActive(pathname: string, href: string) {
  const path = pathname === "/companion" ? "/" : pathname
  return href === "/" ? path === "/" : path === href || path.startsWith(`${href}/`)
}

function NavLink({
  item,
  pathname,
  onNavigate,
}: {
  item: NavItem
  pathname: string
  onNavigate?: () => void
}) {
  const active = isActive(pathname, item.href)
  const Icon = item.icon
  return (
    <Link
      href={item.href}
      onClick={onNavigate}
      aria-current={active ? "page" : undefined}
      className={cn(
        "relative flex items-center gap-2.5 rounded-lg px-2.5 py-[7px] text-sm text-foreground/75 transition-colors hover:bg-foreground/[0.04] hover:text-foreground",
        active &&
          "bg-surface font-medium text-foreground shadow-[0_1px_2px_oklch(0.3_0.03_58/0.06)] ring-1 ring-border/70"
      )}
    >
      <Icon
        className={cn("size-4 shrink-0 text-muted-foreground", active && "text-primary")}
        aria-hidden="true"
      />
      {item.label}
    </Link>
  )
}

function Brand() {
  return (
    <Link href="/" className="flex items-center gap-2.5">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/icons/icon-192.png" alt="" className="size-7 rounded-lg shadow-2xs" />
      <span className="font-serif text-[17px] font-semibold tracking-tight">OwnDesk</span>
    </Link>
  )
}

function SignOut() {
  const [error, setError] = useState("")
  return (
    <>
      <button
        type="button"
        className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-muted-foreground transition-colors hover:bg-surface hover:text-foreground"
        onClick={async () => {
          try {
            const response = await fetch("/api/auth/sign-out", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: "{}",
            })
            if (!response.ok) throw new Error("退出登录失败，请重试")
            window.location.assign("/login")
          } catch (cause) {
            setError(cause instanceof Error ? cause.message : String(cause))
          }
        }}
      >
        <LogOut className="size-4 shrink-0" aria-hidden="true" />
        退出登录
      </button>
      {error && (
        <p role="alert" className="px-2.5 text-xs text-destructive">
          {error}
        </p>
      )}
    </>
  )
}

function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname()
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="shrink-0 px-5 pt-5 pb-4">
        <Brand />
      </div>
      <nav aria-label="主导航" className="min-h-0 flex-1 space-y-5 overflow-y-auto px-3">
        {NAV_GROUPS.map((group, index) => (
          <div key={group.title ?? index} className="space-y-0.5">
            {group.title && (
              <p className="px-2.5 pb-1.5 text-[11px] font-medium tracking-[0.12em] text-faint">
                {group.title}
              </p>
            )}
            {group.items.map((item) => (
              <NavLink
                key={item.href}
                item={item}
                pathname={pathname}
                onNavigate={onNavigate}
              />
            ))}
          </div>
        ))}
      </nav>
      <div className="shrink-0 space-y-0.5 border-t border-hairline px-3 py-3">
        {FOOTER_ITEMS.map((item) => (
          <NavLink
            key={item.href}
            item={item}
            pathname={pathname}
            onNavigate={onNavigate}
          />
        ))}
        <SignOut />
      </div>
    </div>
  )
}

export function AppShell({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="flex h-dvh flex-col md:flex-row">
      <aside
        aria-label="侧边栏"
        className="hidden w-60 shrink-0 border-r border-hairline bg-[oklch(0.955_0.015_76)] md:block"
      >
        <Sidebar />
      </aside>
      <header className="flex shrink-0 items-center gap-2 border-b border-hairline bg-[oklch(0.955_0.015_76)] px-3 py-2 md:hidden">
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger render={<Button variant="ghost" size="sm" />}>
            <MenuIcon className="size-4" aria-hidden="true" />
            菜单
          </DialogTrigger>
          <DialogContent
            showCloseButton={false}
            className="top-0 left-0 flex h-dvh w-64 max-w-[85vw] translate-x-0 translate-y-0 flex-col gap-0 rounded-none bg-[oklch(0.955_0.015_76)] p-0 sm:max-w-64"
          >
            <DialogTitle className="sr-only">菜单</DialogTitle>
            <Sidebar onNavigate={() => setOpen(false)} />
          </DialogContent>
        </Dialog>
        <Brand />
      </header>
      <div className="min-h-0 min-w-0 flex-1 overflow-y-auto">{children}</div>
    </div>
  )
}
