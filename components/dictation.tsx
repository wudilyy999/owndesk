"use client"
import { useEffect, useRef, useState, useSyncExternalStore } from "react"
import { Button } from "@/components/ui/button"
import { useT } from "@/lib/i18n/client"

type Recognition = {
  lang: string
  continuous: boolean
  interimResults: boolean
  onresult:
    | ((event: {
        results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>
        resultIndex: number
      }) => void)
    | null
  onend: (() => void) | null
  onerror: ((event: { error: string }) => void) | null
  start: () => void
  stop: () => void
  abort: () => void
}
export function speechEngine() {
  const host = window as Window & {
    SpeechRecognition?: new () => Recognition
    webkitSpeechRecognition?: new () => Recognition
  }
  return host.SpeechRecognition ?? host.webkitSpeechRecognition
}
const subscribe = () => () => {}
export function Dictation({
  disabled,
  onText,
}: {
  disabled: boolean
  onText: (value: string) => void
}) {
  const t = useT()

  const supported = useSyncExternalStore(
    subscribe,
    () => !!speechEngine(),
    () => false
  )
  const [state, setState] = useState<"idle" | "recording">("idle"),
    [error, setError] = useState("")
  const session = useRef<Recognition | null>(null)
  useEffect(() => {
    return () => {
      const s = session.current
      if (s) {
        s.onresult = null
        s.onerror = null
        s.onend = null
        s.abort()
        session.current = null
      }
    }
  }, [])
  useEffect(() => {
    if (disabled) session.current?.abort()
  }, [disabled])
  if (!supported) return null
  function toggle() {
    if (session.current) {
      session.current.stop()
      return
    }
    const Ctor = speechEngine()
    if (!Ctor) return
    const s = new Ctor()
    session.current = s
    s.lang = document.documentElement.lang || navigator.language || "zh-CN"
    s.continuous = false
    s.interimResults = false
    s.onresult = (e) => {
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i]
        if (r.isFinal && r[0].transcript) onText(r[0].transcript)
      }
    }
    s.onend = () => {
      session.current = null
      setState("idle")
    }
    s.onerror = (e) => {
      setError(
        e.error === "not-allowed"
          ? t("浏览器未允许使用麦克风")
          : e.error === "no-speech"
            ? t("没有听到语音，可再试一次")
            : t("听写未完成，请重试或键入文字")
      )
    }
    setError("")
    try {
      setState("recording")
      s.start()
    } catch {
      session.current = null
      setState("idle")
      setError(t("麦克风未能启动"))
    }
  }
  return (
    <div>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        disabled={disabled}
        onClick={toggle}
        aria-pressed={state === "recording"}
        title={t("说话转成文字，确认后再发送")}
      >
        {state === "recording" ? t("结束听写") : t("听写")}
      </Button>
      {error && <small role="status">{error}</small>}
    </div>
  )
}
