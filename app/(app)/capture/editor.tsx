"use client"
import { useState, useRef, useEffect, useMemo, type PointerEvent } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import type { previousCapture } from "@/lib/capture-tasks"
import { sourcePage, changedPixels, type Mark } from "@/lib/capture"
import { useT } from "@/lib/i18n/client"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { raster, render, sendPicture, openImage } from "./canvas"

type Prior = Awaited<ReturnType<typeof previousCapture>>
export function CaptureEditor({
  prior,
  agents,
}: {
  prior: Prior | null
  agents: { id: string; name: string }[]
}) {
  const t = useT(),
    router = useRouter()
  const [image, setImage] = useState<HTMLCanvasElement | null>(null),
    [source, setSource] = useState(prior?.capture.source ?? "")
  const [marks, setMarks] = useState<Mark[]>(prior?.capture.marks ?? []),
    [draft, setDraft] = useState<Mark | null>(null)
  const [agent, setAgent] = useState(prior?.agent ?? agents[0]?.id ?? ""),
    [goal, setGoal] = useState(prior?.goal ?? "")
  const [error, fail] = useState(""),
    [busy, setBusy] = useState(false),
    [compare, setCompare] = useState<HTMLCanvasElement | null>(null)
  const [showNew, toggle] = useState(false)
  const display = useRef<HTMLCanvasElement>(null),
    from = useRef<{ x: number; y: number } | null>(null)
  const staged = useRef<{
    image: HTMLCanvasElement
    agent: string
    key: string
    request: string
    original?: string
    annotated?: string
  } | null>(null)
  useEffect(() => {
    if (!display.current || !image) return
    render(
      display.current,
      showNew && compare ? compare : image,
      draft ? [...marks, draft] : marks
    )
  }, [image, marks, draft, compare, showNew])
  useEffect(() => {
    let closed = false
    const load = async (blob: Blob, url = "") => {
      try {
        const c = await openImage(blob)
        if (!closed) {
          setImage(c)
          setSource(url)
          fail("")
          if (!prior) {
            setMarks([])
            setCompare(null)
          }
        }
      } catch {
        if (!closed) fail("图片无法打开")
      }
    }
    if (prior) {
      void fetch("/api/uploads/" + prior.original)
        .then(async (r) => {
          if (!r.ok) throw new Error()
          return load(await r.blob(), prior.capture.source)
        })
        .catch(() => {
          if (!closed) fail("找不到原图")
        })
      return () => {
        closed = true
      }
    }
    const paste = (e: ClipboardEvent) => {
      const file = e.clipboardData?.files[0]
      if (file?.type.startsWith("image/")) void load(file)
    }
    const token = location.hash.match(/^#clip=([a-f0-9-]{36})$/)?.[1]
    const receive = (e: MessageEvent) => {
      if (
        !token ||
        !/^chrome-extension:\/\/[a-p]{32}$/.test(e.origin) ||
        e.source !== window.opener ||
        e.data?.token !== token ||
        !(e.data.image instanceof Blob)
      )
        return
      window.removeEventListener("message", receive)
      history.replaceState(null, "", location.pathname)
      void load(e.data.image, sourcePage(e.data.source))
    }
    window.addEventListener("paste", paste)
    window.addEventListener("message", receive)
    if (token) window.opener?.postMessage({ ready: token }, "*")
    return () => {
      closed = true
      window.removeEventListener("paste", paste)
      window.removeEventListener("message", receive)
    }
  }, [prior])
  async function loadFile(file: File, comparison = false) {
    try {
      const c = await openImage(file)
      fail("")
      if (comparison) {
        if (c.width !== image?.width || c.height !== image.height) {
          setCompare(null)
          throw new Error("请使用与原图相同尺寸的对照图")
        }
        setCompare(c)
        toggle(true)
      } else {
        setSource("")
        setImage(c)
        setMarks([])
        setCompare(null)
      }
    } catch (e) {
      fail(e instanceof Error ? e.message : "图片无法打开")
    }
  }
  async function screen() {
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: false,
      })
      try {
        const v = document.createElement("video")
        v.srcObject = stream
        v.muted = true
        await v.play()
        setImage(raster(v, v.videoWidth, v.videoHeight))
        setMarks([])
        setCompare(null)
        setSource("")
        fail("")
      } finally {
        stream.getTracks().forEach((track) => track.stop())
      }
    } catch {
      fail("未取得屏幕图像，可以粘贴或选择图片")
    }
  }
  function point(e: PointerEvent<HTMLCanvasElement>) {
    const c = e.currentTarget,
      b = c.getBoundingClientRect()
    return {
      x: Math.min(
        c.width,
        Math.max(0, Math.round(((e.clientX - b.left) * c.width) / b.width))
      ),
      y: Math.min(
        c.height,
        Math.max(0, Math.round(((e.clientY - b.top) * c.height) / b.height))
      ),
    }
  }
  function drag(e: PointerEvent<HTMLCanvasElement>, done = false) {
    const start = from.current
    if (!start || !e.currentTarget.hasPointerCapture(e.pointerId)) return
    const p = point(e),
      box = {
        x: Math.min(start.x, p.x),
        y: Math.min(start.y, p.y),
        w: Math.abs(start.x - p.x),
        h: Math.abs(start.y - p.y),
        label: "",
      }
    if (!done) {
      setDraft(box)
      return
    }
    from.current = null
    setDraft(null)
    if (box.w >= 5 && box.h >= 5) setMarks((prev) => [...prev, box])
  }
  function crop() {
    const { x, y, w, h } = marks[0],
      c = document.createElement("canvas")
    c.width = w
    c.height = h
    c.getContext("2d")!.drawImage(image!, -x, -y)
    setImage(c)
    setMarks([])
    setCompare(null)
  }
  async function send() {
    if (!image || busy || !marks.length || !goal.trim() || !agent) return
    setBusy(true)
    fail("")
    try {
      const capture = {
        source,
        width: image.width,
        height: image.height,
        marks,
        ...(prior ? { previous: prior.id } : {}),
      }
      const key = JSON.stringify({ capture, goal })
      const same = staged.current?.image === image && staged.current.agent === agent
      if (!same || staged.current?.key !== key)
        staged.current = {
          key,
          image,
          agent,
          request: crypto.randomUUID(),
          original: prior?.original ?? (same ? staged.current?.original : undefined),
        }
      const draft = staged.current!
      draft.original ??= await sendPicture(image, agent, "selection.jpg")
      if (!draft.annotated) {
        const c = document.createElement("canvas")
        render(c, image, marks)
        draft.annotated = await sendPicture(c, agent, "marked.jpg")
      }
      const response = await fetch("/api/tasks", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          agentId: agent,
          goal,
          clientRequestId: draft.request,
          attachmentIds: [draft.original, draft.annotated],
          capture,
        }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error)
      router.push("/tasks?task=" + data.taskId)
    } catch (e) {
      fail(e instanceof Error ? e.message : "交办失败，请重试")
      setBusy(false)
    }
  }
  const differences = useMemo(() => {
    if (!image || !compare) return []
    const pixels = (c: HTMLCanvasElement) =>
      c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data
    const before = pixels(image),
      after = pixels(compare)
    return marks.map((m) => changedPixels(before, after, image.width, m))
  }, [image, compare, marks])
  return (
    <div className="card space-y-4 text-sm">
      {prior ? (
        <div className="flex flex-wrap gap-4 text-primary">
          <Link href={"/tasks?task=" + prior.id}>{t("查看任务")}</Link>
          <a href={"/api/uploads/" + prior.original}>{t("下载原图")}</a>
          <a href={"/api/uploads/" + prior.marked}>{t("下载编号图")}</a>
          {prior.capture.previous && (
            <Link href={"/capture?task=" + prior.capture.previous}>
              {t("上一版标注")}
            </Link>
          )}
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" variant="outline" onClick={screen} disabled={busy}>
            {t("截取屏幕")}
          </Button>
          <label className="max-w-full">
            {t("打开图片")}
            <input
              type="file"
              className="block w-full text-sm"
              accept="image/png,image/jpeg,image/webp,image/gif"
              disabled={busy}
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) void loadFile(f)
                e.target.value = ""
              }}
            />
          </label>
          <p className="text-xs text-muted-foreground">
            {t("也可以粘贴图片，或使用 OwnDesk 浏览器扩展。")}
          </p>
        </div>
      )}
      {error && (
        <p role="alert" className="text-destructive">
          {t(error)}
        </p>
      )}
      {image && (
        <>
          {source && (
            <p className="break-all text-muted-foreground">{t("来源：{0}", source)}</p>
          )}
          <p>
            {t("在图上拖动添加方框，按编号填写要求。只想发送局部时，画一个框后先裁剪。")}
          </p>
          {compare && (
            <div className="flex flex-wrap items-center gap-3">
              <Button type="button" variant="outline" onClick={() => toggle(!showNew)}>
                {t(showNew ? "切回原图" : "切到对照图")}
              </Button>
              <p className="text-xs text-muted-foreground">
                {t("对照图只在本机查看，交办仍使用原图。")}
              </p>
            </div>
          )}
          <div className="rounded-xl border bg-muted/40 p-2">
            <canvas
              ref={display}
              className="mx-auto h-auto max-w-full cursor-crosshair touch-none"
              aria-label={t("圈选画布")}
              onPointerDown={(e) => {
                if (busy || !e.isPrimary) return
                if (marks.length >= 24) {
                  fail("每张图最多标注 24 处")
                  return
                }
                e.currentTarget.setPointerCapture(e.pointerId)
                from.current = point(e)
              }}
              onPointerMove={(e) => drag(e)}
              onPointerUp={(e) => drag(e, true)}
              onPointerCancel={() => {
                from.current = null
                setDraft(null)
              }}
            />
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-xs text-muted-foreground">
              {image.width} × {image.height}
            </span>
            {!prior && marks.length === 1 && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={crop}
                disabled={busy || !!compare}
              >
                {t("只保留框内区域")}
              </Button>
            )}
            {!marks.length && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  setMarks([{ x: 0, y: 0, w: image.width, h: image.height, label: "" }])
                }
              >
                {t("标注整张图")}
              </Button>
            )}
            {!!marks.length && (
              <label className="max-w-full">
                {t("比对新截图")}
                <input
                  type="file"
                  className="block w-full text-sm"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  onChange={(e) => {
                    const f = e.target.files?.[0]
                    if (f) void loadFile(f, true)
                    e.target.value = ""
                  }}
                />
              </label>
            )}
          </div>
          {marks.map((m, i) => (
            <div key={i} className="space-y-1">
              <div className="flex items-center gap-2">
                <span className="font-semibold text-primary">{i + 1}</span>
                <Input
                  className="min-w-0 flex-1"
                  maxLength={160}
                  value={m.label}
                  aria-label={t("标注 {0}", i + 1)}
                  placeholder={t("说明此处要处理什么")}
                  disabled={busy}
                  onChange={(e) =>
                    setMarks(
                      marks.map((v, j) => (j === i ? { ...v, label: e.target.value } : v))
                    )
                  }
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-label={t("删除标注 {0}", i + 1)}
                  disabled={busy}
                  onClick={() => setMarks(marks.filter((_, j) => j !== i))}
                >
                  {t("删除")}
                </Button>
              </div>
              {compare && (
                <p className="text-xs text-muted-foreground">
                  {t("框 {0} 内像素变化约 {1}%", i + 1, differences[i])}
                </p>
              )}
            </div>
          ))}
          <label className="grid gap-1">
            {t("交给哪个助手")}
            <select
              disabled={!!prior || busy}
              value={agent}
              onChange={(e) => setAgent(e.target.value)}
            >
              {agents.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </label>
          <Textarea
            aria-label={t("交办要求")}
            placeholder={t("说明目标和希望收到的结果…")}
            maxLength={16000}
            value={goal}
            onChange={(e) => setGoal(e.target.value)}
            disabled={busy}
          />
          <Button
            type="button"
            disabled={busy || !marks.length || !goal.trim() || !agent}
            onClick={send}
          >
            {t(prior ? "按新标注交办" : "按标注交办")}
          </Button>
        </>
      )}
    </div>
  )
}
