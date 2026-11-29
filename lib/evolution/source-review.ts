import { z } from "zod"
import { HttpError } from "@/lib/errors"
import { redactSecrets } from "@/lib/redact-secrets"
import { git, changedFiles } from "./repo"
import { readImprovement } from "./store"
import { forkImprovement } from "./improvements"
const base = z.object({
  objectiveId: z.string().min(1).max(120),
  roundNo: z.number().int().positive(),
})
export const reviewCommand = z.discriminatedUnion("action", [
  base.extend({ action: z.literal("files") }),
  base.extend({
    action: z.literal("diff"),
    path: z.string().min(1).max(512),
    offset: z.number().int().nonnegative().default(0),
  }),
  base.extend({
    action: z.literal("comment"),
    path: z.string().min(1).max(512),
    head: z.string().regex(/^[0-9a-f]{40,64}$/),
    line: z.number().int().positive(),
    side: z.enum(["old", "new"]),
    note: z.string().trim().min(1).max(1600),
    requestId: z.uuid(),
  }),
])
export function diffRows(text: string) {
  let old = 0,
    next = 0,
    inHunk = false
  return text
    .split("\n")
    .flatMap((text): { text: string; old: number | null; next: number | null }[] => {
      const m = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(text)
      if (m) {
        old = +m[1]
        next = +m[2]
        inHunk = true
        return [{ text, old: null, next: null }]
      }
      if (!inHunk || !/^[-+ ]/.test(text)) return []
      return [
        {
          text: redactSecrets(text).slice(0, 2000),
          old: text.startsWith("+") ? null : old++,
          next: text.startsWith("-") ? null : next++,
        },
      ]
    })
}
export async function sourceReview(owner: string, input: unknown) {
  const cmd = reviewCommand.parse(input),
    value = await readImprovement(cmd.objectiveId)
  if (!value || value.ownerId !== owner) throw new HttpError(404, "改进不存在")
  const c = value.candidates.find((r) => r.roundNo === cmd.roundNo)
  if (!c?.commit || c.phase !== "done") throw new HttpError(409, "候选还未完成")
  const files = await changedFiles(c.parent, c.commit)
  if (cmd.action === "files") return { head: c.commit, files }
  const f = files.find((f) => f.path === cmd.path)
  if (!f) throw new HttpError(404, "不在本轮变更中")
  const lines = diffRows(
    (
      await git([
        "--literal-pathspecs",
        "diff",
        "--no-ext-diff",
        "--no-color",
        "-U3",
        c.parent,
        c.commit,
        "--",
        ...(f.from ? [f.from] : []),
        f.path,
      ])
    ).toString()
  )
  if (cmd.action === "diff")
    return {
      head: c.commit,
      total: lines.length,
      lines: lines.slice(cmd.offset, cmd.offset + 120),
    }
  if (cmd.head !== c.commit) throw new HttpError(409, "版本已改变")
  const line = lines.find((l) => (cmd.side === "old" ? l.old : l.next) === cmd.line)
  if (!line) throw new HttpError(400, "请选择变更中的一行")
  return forkImprovement(
    owner,
    value.objectiveId,
    c.roundNo,
    `审查反馈 ${cmd.head} ${f.path} (${cmd.side}:${cmd.line})\n${line.text}\n主人要求：${cmd.note}`,
    cmd.requestId
  )
}
