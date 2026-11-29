import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { randomUUID } from "node:crypto"
import test from "node:test"
test("isolated editor revisions preserve both sides of conflicts, scope skills and permissions, and pin review line numbers", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "own-source-"))
  const old = process.env.EVOLUTION_DIR
  process.env.EVOLUTION_DIR = root
  try {
    const { editRevision, integrateRevision, projectScope } =
      await import("@/lib/evolution/child-workspace")
    const { gitText } = await import("@/lib/evolution/repo")
    const { diffRows } = await import("@/lib/evolution/source-review")
    const g = (...a: string[]) =>
      execFileSync("git", a, { cwd: root, encoding: "utf8" }).trim()
    g("init", "-q")
    const file = "lib/area/value.ts"
    await mkdir(path.join(root, "lib/area/.agents/skills/check"), { recursive: true })
    await mkdir(path.join(root, "lib/area/.owndesk"))
    for (const [name, text] of [
      [file, "export const value = 10\n"],
      ["AGENTS.md", "Root"],
      ["lib/area/AGENTS.md", "Use units"],
      ["lib/area/.agents/skills/check/SKILL.md", "Measure units"],
      ["lib/area/.owndesk/tools.json", '["read_lines", "report", "admin"]'],
    ])
      await writeFile(path.join(root, name), text)
    g("add", ".")
    g(
      "-c",
      "user.email=fixture@example.test",
      "-c",
      "user.name=Fixture",
      "commit",
      "-qm",
      "base"
    )
    const base = g("rev-parse", "HEAD")
    g("clone", "--bare", "-q", ".", "versions.git")
    const scope = await projectScope(base, [file], ["read_lines", "edit_file", "report"])
    assert.deepEqual(scope.tools, ["read_lines", "report"])
    assert.deepEqual(
      scope.rules.map((r) => r.text.trim()),
      ["Root", "Use units"]
    )
    assert.equal(scope.skills.length, 1)
    assert.equal(
      (await projectScope(base, ["app/other.ts"], ["read_lines", "edit_file"])).skills
        .length,
      0
    )
    const job = () => ({ files: [file], revision: base, id: randomUUID() })
    const a = job(),
      b = job()
    const [x, y] = await Promise.all([
      editRevision(a, base, { path: file, before: "10", after: "12" }),
      editRevision(b, base, { path: file, before: "10", after: "15" }),
    ])
    assert.equal(await gitText(["show", base + ":" + file]), "export const value = 10")
    assert.notEqual(x, y)
    const merged = await integrateRevision(x, y, [file])
    assert.equal(merged.conflicts?.[0].path, file)
    assert(
      merged.conflicts[0].lead.includes("12") && merged.conflicts[0].child.includes("15")
    )
    const r = await integrateRevision(
      x,
      y,
      [file],
      [{ path: file, text: "export const value = 12 + 15\n" }]
    )
    assert(r.commit)
    assert.deepEqual(
      (await gitText(["rev-list", "--parents", "-n", "1", r.commit])).split(" ").slice(1),
      [x, y]
    )
    assert.equal(
      await gitText(["show", r.commit + ":" + file]),
      "export const value = 12 + 15"
    )
    const rows = diffRows(await gitText(["diff", x, r.commit, "--", file]))
    assert(rows.some((l) => l.old === 1 && l.next === null))
    assert(rows.some((l) => l.next === 1 && l.text.includes("12 + 15")))
    await assert.rejects(
      editRevision(a, x, { path: "worker/out.ts", before: "", after: "x" }),
      /assignment/
    )
    await assert.rejects(
      editRevision({ ...a, files: ["lib/auth.ts"] }, x, {
        path: "lib/auth.ts",
        before: "",
        after: "x",
      }),
      /assignment/
    )
  } finally {
    if (old === undefined) delete process.env.EVOLUTION_DIR
    else process.env.EVOLUTION_DIR = old
    await rm(root, { recursive: true, force: true })
  }
})

test("guided analyst keeps recent turns and uses a saved report only on overflow", async () => {
  const { analystHistory } = await import("@/lib/agent/analyst-history")
  const history: import("ai").ModelMessage[] = [
    { role: "user", content: "original goal" },
    { role: "user", content: "old detail ".repeat(12000) },
    { role: "assistant", content: "Standalone report: use kilograms." },
    { role: "user", content: "Compare these numbers" },
  ]
  assert.deepEqual(analystHistory("custom/test", history, 100000), history)
  const compact = JSON.stringify(analystHistory("custom/test", history, 4096))
  assert(!compact.includes("old detail"))
  for (const fact of ["original goal", "use kilograms", "Compare these numbers"])
    assert(compact.includes(fact))
})
