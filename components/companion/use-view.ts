"use client"
import { useEffect, useState } from "react"
import { api, errorCode, NO_AGENT, type View } from "@/components/companion/shared"

// Loads the assistant's profile once for pages that need its id and time zone.
export function useCompanionView() {
  const [view, setView] = useState<View | null>(null)
  const [error, setError] = useState("")
  useEffect(() => {
    api<View>("/api/companion")
      .then(setView)
      .catch((cause) =>
        setError(
          errorCode(cause) === NO_AGENT
            ? NO_AGENT
            : cause instanceof Error
              ? cause.message
              : String(cause)
        )
      )
  }, [])
  return { view, setView, error }
}
