"use client"
import { useState } from "react"
import { useT } from "@/lib/i18n/client"
import { CompanionTask } from "@/components/companion-task"
export function ContinueTask({ id }: { id: string }) {
  const [open, setOpen] = useState(false),
    t = useT()
  return (
    <details onToggle={(e) => setOpen(e.currentTarget.open)} className="pb-3 text-sm">
      <summary className="cursor-pointer text-primary">{t("在这里处理任务")}</summary>
      {open && <CompanionTask taskId={id} />}
    </details>
  )
}
