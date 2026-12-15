"use client"
import { useState, useRef, useEffect } from "react"
import { useT } from "@/lib/i18n/client"
import { Button } from "@/components/ui/button"
import { speechEngine } from "./dictation"

type Session = { end: () => void; interrupt: () => void }
export function VoiceDialog({
  disabled,
  onActive,
  send,
}: {
  disabled: boolean
  onActive: (active: boolean) => void
  send: (text: string, bubble: (message: string) => void) => Promise<boolean>
}) {
  const t = useT()
  const session = useRef<Session | null>(null)
  const [state, show] = useState<"idle" | "listening" | "waiting" | "reading">("idle"),
    [preview, display] = useState(""),
    [error, fail] = useState("")
  useEffect(() => {
    const hide = () => {
      if (document.hidden) session.current?.end()
    }
    document.addEventListener("visibilitychange", hide)
    return () => {
      document.removeEventListener("visibilitychange", hide)
      session.current?.end()
    }
  }, [])
  function start() {
    const Engine = speechEngine()
    if (!Engine || !window.speechSynthesis || !window.SpeechSynthesisUtterance) {
      fail(t("此浏览器不支持连续语音，可以改用文字或听写。"))
      return
    }
    if (session.current) return
    const lang = document.documentElement.lang || navigator.language
    const synth = window.speechSynthesis
    let recognition: InstanceType<typeof Engine> | null = null,
      done = false,
      pending = false,
      muted = false,
      playback = 0,
      lines = 0
    function end(reason?: string) {
      if (done) return
      done = true
      session.current = null
      recognition?.abort()
      synth.cancel()
      show("idle")
      display("")
      onActive(false)
      if (reason) fail(t(reason))
    }
    function interrupt() {
      if (done || !lines) return
      muted = true
      playback++
      lines = 0
      synth.cancel()
      if (!pending) listen()
      else show("waiting")
    }
    function listen() {
      if (done || pending || recognition || lines || document.hidden) return
      const s = new Engine!()
      recognition = s
      s.continuous = false
      s.interimResults = true
      s.lang = lang
      const parts: string[] = []
      s.onresult = (e) => {
        if (done || s !== recognition) return
        let live = ""
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const row = e.results[i]
          if (row.isFinal) parts[i] = row[0].transcript
          else live += row[0].transcript
        }
        display(parts.join("") + live)
      }
      s.onerror = (e) => {
        if (s === recognition)
          end(
            e.error === "not-allowed"
              ? "浏览器未允许使用麦克风"
              : e.error === "no-speech"
                ? "没有听到语音，可再试一次"
                : "听写未完成，请重试或键入文字"
          )
      }
      s.onend = () => {
        if (done || s !== recognition) return
        recognition = null
        const text = parts.join("").trim()
        if (!text) {
          end("没有听到语音，可再试一次")
          return
        }
        if (text.length > 4000) {
          end("这一段太长，请分开说")
          return
        }
        pending = true
        muted = false
        show("waiting")
        display(text)
        void send(text, (bubble) => {
          if (done || muted || !bubble.trim()) return
          const generation = playback
          const utterance = new SpeechSynthesisUtterance(bubble)
          utterance.lang = lang
          lines++
          show("reading")
          utterance.onend = () => {
            if (done || muted || generation !== playback) return
            lines--
            if (!lines) {
              if (pending) show("waiting")
              else listen()
            }
          }
          utterance.onerror = () => {
            if (!done && !muted && generation === playback)
              end("朗读已中断，回复保留在对话中")
          }
          synth.speak(utterance)
        })
          .then((ok) => {
            pending = false
            if (done) return
            if (!ok) {
              end()
              return
            }
            if (!lines) listen()
          })
          .catch(() => end("语音发送失败，请在对话里核对"))
      }
      show("listening")
      display("")
      try {
        s.start()
      } catch {
        end("麦克风未能启动")
      }
    }
    session.current = { end: () => end(), interrupt }
    fail("")
    onActive(true)
    listen()
  }
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
      {state === "idle" ? (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={disabled}
          title={t("一句说完自动发送，朗读后继续听")}
          onClick={start}
        >
          {t("语音对话")}
        </Button>
      ) : (
        <>
          <span role="status" className="max-w-full text-sm [overflow-wrap:anywhere]">
            {t(
              state === "listening"
                ? "正在听，说完自动发送"
                : state === "waiting"
                  ? "正在等回复"
                  : "正在朗读"
            )}{" "}
            {preview}
          </span>
          {state === "reading" && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => session.current?.interrupt()}
            >
              {t("打断朗读")}
            </Button>
          )}
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => session.current?.end()}
          >
            {t("结束语音")}
          </Button>
        </>
      )}
      {error && (
        <span role="status" className="text-xs text-muted-foreground">
          {error}
        </span>
      )}
    </div>
  )
}
