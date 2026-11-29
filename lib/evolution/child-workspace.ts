// Private indexes give parallel editors independent Git trees without checking candidate files out on the host.
import { mkdtemp, writeFile, rm } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { z } from "zod"
import { git, gitText, labIdentity, changedFiles, patch } from "./repo"
import { checkChanges, scanAddedLines, addedLines, isProtectedPath } from "./policy"
import { redactSecrets } from "@/lib/redact-secrets"
// Project instructions apply to every source path (including docs and config); edit rights remain narrower.
export const projectPath = z
  .string()
  .min(1)
  .max(300)
  .refine(
    (s) =>
      !s.startsWith("/") &&
      /^[a-zA-Z0-9_@()[\] .+/-]+$/.test(s) &&
      !s.split("/").some((p) => p === ".." || p === ".git")
  )
  .transform((s) => path.posix.normalize(s))
export const assignedPath = z
  .string()
  .max(240)
  .regex(
    /^(?:app|components|lib|worker|tests)\/(?:[a-zA-Z0-9_@()[\] -]+\/)*[a-zA-Z0-9_@()[\] .-]+\.(?:ts|tsx|mjs|js|json|css|md)$/
  )
  .refine((s) => s.split("/").every((p) => p && !p.startsWith(".")))
export const childEdit = z.object({
  path: assignedPath,
  before: z.string().max(16000),
  after: z.string().max(16000),
})
const oid = z.string().regex(/^[0-9a-f]{40,64}$/)
async function fileAt(revision: string, file: string) {
  const row = (await git(["ls-tree", "-z", oid.parse(revision), "--", file])).toString()
  if (!row) return null
  const match = /^(100644|100755) blob ([a-f0-9]+)\t/.exec(row)
  if (!match) throw Error("Expected a regular file")
  const size = Number(await gitText(["cat-file", "-s", match[2]]))
  if (size > 1024 * 1024) throw Error("File is too large")
  return { mode: match[1], text: (await git(["cat-file", "blob", match[2]])).toString() }
}
async function put(tree: string, file: string, text: string, mode: string) {
  const dir = await mkdtemp(path.join(os.tmpdir(), "owndesk-editor-"))
  try {
    const blob = path.join(dir, "blob")
    await writeFile(blob, text)
    const id = await gitText(["hash-object", "-w", "--", blob])
    const index = { GIT_INDEX_FILE: path.join(dir, "index") }
    await git(["read-tree", tree], index)
    await git(["update-index", "--add", "--cacheinfo", mode, id, file], index)
    return await gitText(["write-tree"], index)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}
async function permitted(base: string, head: string, files: string[]) {
  const changes = await changedFiles(base, head)
  if (changes.some((f) => !files.includes(f.path) || (f.from && !files.includes(f.from))))
    throw Error("Change outside assignment")
  const findings = checkChanges(changes)
  if (findings.length) throw Error(findings[0].detail)
  if (scanAddedLines(addedLines(await patch(base, head, 0))).length)
    throw Error("Change contains a secret")
}
export async function editRevision(
  job: { id: string; revision: string; files: string[] },
  current: string,
  raw: unknown
) {
  const e = childEdit.parse(raw)
  if (!job.files.includes(e.path) || isProtectedPath(e.path))
    throw Error("Path outside writable assignment")
  const old = await fileAt(current, e.path)
  if (old ? !e.before || old.text.split(e.before).length !== 2 : e.before !== "")
    throw Error("Edit requires one exact match, or an empty before for a new file")
  const text = old ? old.text.replace(e.before, () => e.after) : e.after
  const tree = await put(current, e.path, text, old?.mode ?? "100644")
  const next = await gitText(
    ["commit-tree", tree, "-p", current, "-m", "Isolated child edit"],
    labIdentity
  )
  await permitted(job.revision, next, job.files)
  await git([
    "update-ref",
    `refs/heads/child/${z.uuid().parse(job.id)}`,
    next,
    current === job.revision ? "0".repeat(next.length) : current,
  ])
  return next
}
export const resolution = z.object({ path: assignedPath, text: z.string().max(100000) })
export async function integrateRevision(
  lead: string,
  child: string,
  files: string[],
  decisions: z.infer<typeof resolution>[] = []
) {
  let raw: Buffer
  try {
    raw = await git([
      "merge-tree",
      "--write-tree",
      "--name-only",
      "--no-messages",
      "-z",
      oid.parse(lead),
      oid.parse(child),
    ])
  } catch (e) {
    const err = e as { code?: number; stdout?: Buffer }
    if (err.code !== 1 || !Buffer.isBuffer(err.stdout)) throw e
    raw = err.stdout
  }
  const [initial, ...names] = raw.toString().split("\0")
  let tree = oid.parse(initial)
  const conflicts = names.filter(Boolean)
  if (conflicts.some((f) => !files.includes(f)))
    throw Error("Conflict outside assignment")
  if (conflicts.length && !decisions.length)
    return {
      conflicts: await Promise.all(
        conflicts.map(async (path) => ({
          path,
          lead: redactSecrets((await fileAt(lead, path))?.text ?? "").slice(0, 12000),
          child: redactSecrets((await fileAt(child, path))?.text ?? "").slice(0, 12000),
        }))
      ),
    }
  if (
    decisions.length !== conflicts.length ||
    conflicts.some((f) => !decisions.find((d) => d.path === f))
  )
    throw Error("Resolve each conflicting path once")
  for (const d of decisions)
    tree = await put(tree, d.path, d.text, (await fileAt(lead, d.path))?.mode ?? "100644")
  if (tree === (await gitText(["rev-parse", lead + "^{tree}"]))) return { commit: lead }
  const commit = await gitText(
    [
      "commit-tree",
      tree,
      "-p",
      lead,
      "-p",
      child,
      "-m",
      "Integrate reviewed child changes",
    ],
    labIdentity
  )
  await permitted(lead, commit, files)
  return { commit }
}
export async function projectScope(
  revision: string,
  files: string[],
  available: string[]
) {
  const dirs = new Set([""])
  for (const f of files) {
    let d = ""
    for (const p of projectPath.parse(f).split("/").slice(0, -1)) {
      d += p + "/"
      dirs.add(d)
    }
  }
  const rules: { path: string; text: string }[] = [],
    skills: { path: string; text: string }[] = []
  let tools = available
  const names = (await git(["ls-tree", "-r", "-z", "--name-only", oid.parse(revision)]))
    .toString()
    .split("\0")
  for (const dir of [...dirs].sort((a, b) => a.length - b.length || a.localeCompare(b))) {
    for (const f of [
      dir + "AGENTS.md",
      dir + ".owndesk/tools.json",
      ...names
        .filter(
          (n) =>
            n.startsWith(dir + ".agents/skills/") &&
            /^[\w-]+\/SKILL\.md$/.test(n.slice((dir + ".agents/skills/").length))
        )
        .sort()
        .slice(0, 8),
    ]) {
      if (!names.includes(f)) continue
      const value = await fileAt(revision, f)
      if (!value) continue
      if (f.endsWith("tools.json")) {
        const allow = z.array(z.string()).parse(JSON.parse(value.text))
        tools = tools.filter((t) => allow.includes(t))
      } else {
        const list = f.endsWith("SKILL.md") ? skills : rules
        list.push({ path: f, text: redactSecrets(value.text).slice(0, 1800) })
      }
    }
  }
  return { revision, rules, skills, tools }
}
