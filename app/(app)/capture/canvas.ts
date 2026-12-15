import type { Mark } from "@/lib/capture"
export function raster(image: CanvasImageSource, w: number, h: number) {
  const ratio = Math.min(1, 1280 / Math.max(w, h))
  const c = document.createElement("canvas")
  c.width = Math.max(1, Math.round(w * ratio))
  c.height = Math.max(1, Math.round(h * ratio))
  const ctx = c.getContext("2d")!
  ctx.fillStyle = "#fff"
  ctx.fillRect(0, 0, c.width, c.height)
  ctx.drawImage(image, 0, 0, c.width, c.height)
  return c
}
export async function openImage(blob: Blob) {
  if (
    !["image/webp", "image/png", "image/jpeg", "image/gif"].includes(blob.type) ||
    blob.size > 20 * 1024 * 1024
  )
    throw new Error("请选择 20 MB 以内的常用图片")
  const bmp = await createImageBitmap(blob)
  try {
    return raster(bmp, bmp.width, bmp.height)
  } finally {
    bmp.close()
  }
}
export function render(
  target: HTMLCanvasElement,
  source: HTMLCanvasElement,
  marks: Mark[]
) {
  target.width = source.width
  target.height = source.height
  const ctx = target.getContext("2d")!
  ctx.drawImage(source, 0, 0)
  const size = Math.max(12, Math.min(32, Math.round(target.width / 34)))
  ctx.font = "bold " + Math.round(size * 0.72) + "px sans-serif"
  ctx.textAlign = "center"
  ctx.textBaseline = "middle"
  marks.forEach(({ x, y, w, h }, i) => {
    ctx.lineWidth = Math.max(2, Math.round(size / 8))
    ctx.strokeStyle = ctx.fillStyle = "#e11d48"
    ctx.strokeRect(x + 1, y + 1, w - 2, h - 2)
    const bx = Math.min(x, target.width - size),
      by = Math.max(0, y - size)
    ctx.fillRect(bx, by, size, size)
    ctx.fillStyle = "white"
    ctx.fillText(String(i + 1), bx + size / 2, by + size / 2)
  })
}
export async function sendPicture(
  canvas: HTMLCanvasElement,
  agent: string,
  name: string
) {
  const bytes = await new Promise<Blob>((ok, fail) =>
    canvas.toBlob(
      (v) => (v ? ok(v) : fail(new Error("图片编码失败"))),
      "image/jpeg",
      0.95
    )
  )
  const data = new FormData()
  data.set("file", bytes, name)
  const res = await fetch("/api/uploads?agentId=" + encodeURIComponent(agent), {
    method: "POST",
    body: data,
  })
  const result = await res.json()
  if (!res.ok) throw new Error(result.error)
  return result.id as string
}
