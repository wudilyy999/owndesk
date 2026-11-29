"use client"
import { useEffect, useState } from "react"
import { api, type View } from "@/components/companion/shared"

// Loads the assistant's profile once for pages that need its id and time zone.
export function useCompanionView() {
  const [view, setView] = useState<View | null>(null)
  const [error, setError] = useState("")
  useEffect(() => {
    api<View>("/api/companion")
      .then(setView)
      .catch((cause) => setError(cause instanceof Error ? cause.message : String(cause)))
  }, [])
  return { view, setView, error }
}
