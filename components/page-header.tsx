import type { ReactNode } from "react"

export function PageLayout({
  title,
  description,
  actions,
  children,
}: {
  title: string
  description?: ReactNode
  actions?: ReactNode
  children: ReactNode
}) {
  return (
    <main className="mx-auto w-full max-w-4xl space-y-6 px-4 py-7 sm:space-y-7 sm:px-10 sm:py-10">
      <header className="flex flex-wrap items-end justify-between gap-3 pb-1">
        <div className="min-w-0 space-y-2">
          <h1 className="text-[28px] leading-tight font-semibold tracking-tight sm:text-[32px]">
            {title}
          </h1>
          {description && (
            <p className="max-w-2xl text-sm leading-6 text-muted-foreground">
              {description}
            </p>
          )}
        </div>
        {actions}
      </header>
      {children}
    </main>
  )
}

export function EmptyState({
  title,
  children,
  action,
}: {
  title: string
  children?: ReactNode
  action?: ReactNode
}) {
  return (
    <div className="space-y-2 rounded-2xl border border-dashed border-edge-strong bg-surface/60 px-5 py-10 text-center shadow-recess">
      <p className="font-medium">{title}</p>
      {children && (
        <p className="mx-auto max-w-md text-sm leading-6 text-muted-foreground">
          {children}
        </p>
      )}
      {action && <div className="pt-2">{action}</div>}
    </div>
  )
}
