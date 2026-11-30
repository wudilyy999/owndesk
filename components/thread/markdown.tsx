"use client"
// Adapted from the pinned MIT upstream Markdown wrapper; block raw HTML and auto-loaded remote images.

import { memo } from "react"
import { createCodePlugin } from "@streamdown/code"
import { Streamdown } from "streamdown"

import { cn } from "@/lib/utils"
import { useT } from "@/lib/i18n/client"

const code = createCodePlugin({ themes: ["github-light", "github-dark-dimmed"] })

export const Markdown = memo(function Markdown({
  children,
  streaming,
  className,
}: {
  children: string
  streaming?: boolean
  className?: string
}) {
  const t = useT()

  return (
    <Streamdown
      className={cn("prose-owndesk min-w-0", className)}
      plugins={{ code }}
      skipHtml
      components={{
        img: ({ alt }) => (
          <span className="text-muted-foreground">
            {t("[图片未自动加载：{0}", alt || t("外部图片"))}]
          </span>
        ),
      }}
      isAnimating={streaming}
      mode={streaming ? "streaming" : "static"}
      parseIncompleteMarkdown={!!streaming}
    >
      {children}
    </Streamdown>
  )
})
