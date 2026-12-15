"use client"
import { useEffect } from "react"
import { useRouter } from "next/navigation"

export function RefreshPage() {
  const router = useRouter()
  useEffect(() => {
    const refresh = () => {
      if (
        !document.hidden &&
        !document.querySelector("main details[open],main form:focus-within")
      )
        router.refresh()
    }
    const timer = setInterval(refresh, 60000)
    document.addEventListener("visibilitychange", refresh)
    return () => {
      clearInterval(timer)
      document.removeEventListener("visibilitychange", refresh)
    }
  }, [router])
  return null
}
