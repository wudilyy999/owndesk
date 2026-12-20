"use client"

import { useState, type ReactNode } from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import {
  Activity,
  Inbox,
  BookOpen,
  Brain,
  CalendarClock,
  ListRestart,
  ChartNoAxesCombined,
  GitBranch,
  Goal,
  Library,
  PanelsTopLeft,
  ListChecks,
  LogOut,
  MenuIcon,
  MessageCircle,
  Settings,
  Sparkles,
  Workflow,
  UsersRound,
  ScanLine,
  WalletCards,
  HeartPulse,
  FolderOpen,
} from "lucide-react"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { LanguageSwitch } from "@/components/language-switch"
import { useT } from "@/lib/i18n/client"

type NavItem = { href: string; label: string; icon: typeof MessageCircle }

// Labels are Chinese source text; the sidebar translates them when it renders
const NAV_GROUPS: { title?: string; items: NavItem[] }[] = [
  {
    items: [
      { href: "/", label: "对话", icon: MessageCircle },
      { href: "/activity", label: "活动中心", icon: Inbox },
      { href: "/tasks", label: "任务", icon: ListChecks },
      { href: "/teams", label: "助手团队", icon: UsersRound },
      { href: "/capture", label: "圈选交办", icon: ScanLine },
      { href: "/device", label: "本机文件", icon: FolderOpen },
      { href: "/room", label: "动态", icon: Activity },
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
      { href: "/pages", label: "跟踪页", icon: PanelsTopLeft },
      { href: "/library", label: "资料库", icon: Library },
      { href: "/wallet", label: "钱包", icon: WalletCards },
      { href: "/health", label: "健康记录", icon: HeartPulse },
      { href: "/memory", label: "记忆", icon: Brain },
      { href: "/manuals", label: "操作手册", icon: BookOpen },
      { href: "/workflows", label: "电脑流程", icon: Workflow },
    ],
  },
  {
    title: "改进",
    items: [
      { href: "/corrections", label: "个人做法", icon: ListRestart },
      { href: "/improvements", label: "自我改进", icon: Sparkles },
      { href: "/versions", label: "版本", icon: GitBranch },
    ],
  },
]

const FOOTER_ITEMS: NavItem[] = [
  { href: "/usage", label: "用量与预算", icon: ChartNoAxesCombined },
  { href: "/settings", label: "设置", icon: Settings },
]

const sidebarTone = "bg-sidebar"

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
  const t = useT()
  const active = isActive(pathname, item.href)
  const Icon = item.icon
  return (
    <Link
      href={item.href}
      onClick={onNavigate}
      aria-current={active ? "page" : undefined}
      className={cn(
        "group relative flex items-center gap-2.5 rounded-lg px-2.5 py-[7px] text-[13.5px] text-foreground/70 transition-colors hover:bg-foreground/[0.045] hover:text-foreground",
        active && "bg-surface font-medium text-foreground shadow-tile ring-1 ring-edge"
      )}
    >
      {active && (
        <span
          aria-hidden="true"
          className="absolute top-1/2 -left-3 h-4 w-[3px] -translate-y-1/2 rounded-r-full bg-primary"
        />
      )}
      <Icon
        className={cn(
          "size-4 shrink-0 text-muted-foreground transition-colors group-hover:text-foreground/80",
          active && "text-primary group-hover:text-primary"
        )}
        aria-hidden="true"
      />
      <span className="truncate">{t(item.label)}</span>
    </Link>
  )
}

function Brand() {
  return (
    <Link href="/" className="flex items-center gap-2.5 rounded-lg">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/icons/icon-192.png" alt="" className="size-7 rounded-lg shadow-2xs" />
      <span className="font-serif text-[17px] font-semibold tracking-tight">OwnDesk</span>
    </Link>
  )
}

function SignOut() {
  const t = useT()
  const [error, setError] = useState("")
  return (
    <>
      <button
        type="button"
        className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-[7px] text-[13.5px] text-muted-foreground transition-colors hover:bg-foreground/[0.045] hover:text-foreground"
        onClick={async () => {
          try {
            const response = await fetch("/api/auth/sign-out", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: "{}",
            })
            if (!response.ok) throw new Error(t("退出登录失败，请重试"))
            window.location.assign("/login")
          } catch (cause) {
            setError(cause instanceof Error ? cause.message : String(cause))
          }
        }}
      >
        <LogOut className="size-4 shrink-0" aria-hidden="true" />
        {t("退出登录")}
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
  const t = useT()
  const pathname = usePathname()
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="shrink-0 px-5 pt-5 pb-5">
        <Brand />
      </div>
      <nav
        aria-label={t("主导航")}
        className="min-h-0 flex-1 space-y-6 overflow-y-auto px-3 pb-4"
      >
        {NAV_GROUPS.map((group, index) => (
          <div key={group.title ?? index} className="space-y-0.5">
            {group.title && (
              <p className="px-2.5 pb-1.5 text-[11px] font-medium tracking-[0.08em] text-faint">
                {t(group.title)}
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
        <div className="px-1 pt-2">
          <LanguageSwitch compact />
        </div>
      </div>
    </div>
  )
}

export function AppShell({ children }: { children: ReactNode }) {
  const t = useT()
  const [open, setOpen] = useState(false)
  return (
    <div className="app-canvas flex h-dvh flex-col md:flex-row">
      <aside
        aria-label={t("侧边栏")}
        className={cn(
          "relative z-10 hidden w-60 shrink-0 border-r border-edge shadow-[1px_0_0_oklch(1_0_0/0.55),6px_0_18px_-14px_oklch(0.3_0.05_50/0.25)] md:block",
          sidebarTone
        )}
      >
        <Sidebar />
      </aside>
      <header
        className={cn(
          "flex shrink-0 items-center gap-2 border-b border-edge px-3 py-2 shadow-xs md:hidden",
          sidebarTone
        )}
      >
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger render={<Button variant="ghost" size="sm" />}>
            <MenuIcon className="size-4" aria-hidden="true" />
            {t("菜单")}
          </DialogTrigger>
          <DialogContent
            showCloseButton={false}
            className={cn(
              "top-0 left-0 flex h-dvh w-64 max-w-[85vw] translate-x-0 translate-y-0 flex-col gap-0 rounded-none p-0 sm:max-w-64",
              sidebarTone
            )}
          >
            <DialogTitle className="sr-only">{t("菜单")}</DialogTitle>
            <Sidebar onNavigate={() => setOpen(false)} />
          </DialogContent>
        </Dialog>
        <Brand />
      </header>
      <div className="min-h-0 min-w-0 flex-1 overflow-y-auto">{children}</div>
    </div>
  )
}
