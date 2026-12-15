import { z } from "zod"
export function sourcePage(raw: string) {
  try {
    const u = new URL(raw)
    if ((u.protocol === "https:" || u.protocol === "http:") && !u.username && !u.password)
      return u.origin + u.pathname
  } catch {
    return ""
  }
  return ""
}
const dim = z.number().int().min(1).max(1280)
const offset = z.number().int().min(0).max(1279)
export const captureSchema = z
  .object({
    source: z
      .string()
      .max(2048)
      .refine((v) => !v || sourcePage(v) === v),
    width: dim,
    height: dim,
    previous: z.uuid().optional(),
    marks: z
      .array(
        z.object({
          x: offset,
          y: offset,
          w: dim,
          h: dim,
          label: z.string().trim().max(160),
        })
      )
      .min(1)
      .max(24),
  })
  .refine((v) => v.marks.every((m) => m.x + m.w <= v.width && m.y + m.h <= v.height))
export type Capture = z.infer<typeof captureSchema>
export type Mark = Capture["marks"][number]
export function changedPixels(
  a: Uint8ClampedArray,
  b: Uint8ClampedArray,
  width: number,
  m: Mark
) {
  let changed = 0
  for (let y = m.y; y < m.y + m.h; y++)
    for (let x = m.x; x < m.x + m.w; x++) {
      const i = (width * y + x) * 4
      // Ignore small color fluctuations from JPEG recompression.
      if (
        Math.max(
          Math.abs(a[i] - b[i]),
          Math.abs(a[i + 1] - b[i + 1]),
          Math.abs(a[i + 2] - b[i + 2])
        ) > 24
      )
        changed++
    }
  return Math.round((1000 * changed) / (m.w * m.h)) / 10
}
