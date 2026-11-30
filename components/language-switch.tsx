"use client"
// Interface language picker, shown in the sidebar and in Settings
import { Languages } from "lucide-react"
import { cn } from "@/lib/utils"
import { LOCALES, LOCALE_NAMES } from "@/lib/i18n/core"
import { setLocale, useLocale, useT } from "@/lib/i18n/client"

export function LanguageSwitch({ compact = false }: { compact?: boolean }) {
  const t = useT()
  const locale = useLocale()
  return (
    <div
      role="radiogroup"
      aria-label={t("界面语言")}
      className={cn(
        "flex items-center gap-1 rounded-lg",
        compact
          ? "text-xs"
          : "w-fit border border-border bg-surface p-1 text-sm shadow-2xs"
      )}
    >
      <Languages
        className={cn(
          "shrink-0 text-muted-foreground",
          compact ? "mx-1.5 size-3.5" : "mx-1.5 size-4"
        )}
        aria-hidden="true"
      />
      {LOCALES.map((option) => (
        <button
          key={option}
          type="button"
          role="radio"
          aria-checked={option === locale}
          onClick={() => option !== locale && setLocale(option)}
          className={cn(
            "rounded-md px-2 py-1 text-muted-foreground transition-colors hover:text-foreground",
            option === locale && "bg-foreground/[0.06] font-medium text-foreground"
          )}
        >
          {LOCALE_NAMES[option]}
        </button>
      ))}
    </div>
  )
}
