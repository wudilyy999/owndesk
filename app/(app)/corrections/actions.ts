"use server"
import { randomUUID } from "node:crypto"
import { headers } from "next/headers"
import { revalidatePath } from "next/cache"
import { redirect } from "next/navigation"
import { z } from "zod"
import { requireOwner } from "@/lib/auth"
import { HttpError } from "@/lib/errors"
import {
  saveCorrection,
  sourceArtifact,
  revokeCorrection,
} from "@/lib/evolution/corrections"
import {
  applyRule,
  inferRules,
  correctionInput,
  type Rule,
  type Example,
} from "@/lib/evolution/correction-rules"

export type Preview = {
  error?: string
  proposal?: {
    id: string
    example: Example
    options: {
      index: number
      rule: Rule
      changes: number
      before: string
      after: string
    }[]
  }
}
export async function previewCorrection(
  artifact: string,
  _state: Preview,
  form: FormData
): Promise<Preview> {
  const owner = await requireOwner(await headers())
  try {
    const source = await sourceArtifact(owner.userId, artifact)
    const example = correctionInput.parse(Object.fromEntries(form))
    const rules = inferRules(source.name, source.text, example)
    const options = rules.flatMap((rule, index) => {
      try {
        const { changes, before, after } = applyRule(source.text, rule)
        return [{ index, rule, changes, before, after }]
      } catch (e) {
        // A candidate can fit the example but encounter a missing number on another row.
        if (e instanceof HttpError && rule.kind === "formula") return []
        throw e
      }
    })
    return { proposal: { id: randomUUID(), example, options } }
  } catch (e) {
    if (e instanceof HttpError) return { error: e.message }
    if (e instanceof z.ZodError) return { error: "请检查更正内容和数据行" }
    throw e
  }
}
export async function applyCorrection(
  artifact: string,
  id: string,
  example: Example,
  form: FormData
) {
  const owner = await requireOwner(await headers())
  try {
    const input = z
      .object({
        choice: z.coerce.number().int().nonnegative(),
        scope: z.enum(["once", "future"]),
      })
      .parse(Object.fromEntries(form))
    await saveCorrection(
      owner.userId,
      z.uuid().parse(id),
      artifact,
      example,
      input.choice,
      input.scope === "future"
    )
  } catch (e) {
    if (!(e instanceof HttpError)) throw e
    redirect(
      "/corrections?artifact=" +
        encodeURIComponent(artifact) +
        "&error=" +
        encodeURIComponent(e.message)
    )
  }
  revalidatePath("/corrections")
  redirect("/corrections?artifact=" + encodeURIComponent(artifact) + "#history")
}
export async function undoCorrection(id: string) {
  const owner = await requireOwner(await headers())
  await revokeCorrection(owner.userId, id)
  revalidatePath("/corrections")
}
