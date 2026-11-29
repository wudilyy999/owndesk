// Dedicated test image, no model or host filesystem mounts. Set OWNDESK_TEST_LAB_IMAGE to an installed lab image.
import { execFileSync } from "node:child_process"
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { randomUUID } from "node:crypto"
import os from "node:os"
import path from "node:path"
import assert from "node:assert/strict"
const image = process.env.OWNDESK_TEST_LAB_IMAGE
assert(image?.startsWith("owndesk-lab:"))
const root = await mkdtemp(path.join(os.tmpdir(), "own-merge-probe-"))
process.env.EVOLUTION_DIR = root
const { startLab, stopLab, loadCommit } = await import("@/lib/evolution/lab")
const { editRevision, integrateRevision } =
  await import("@/lib/evolution/child-workspace")
const { verifyIntegrated } = await import("@/lib/evolution/reformer")
const task = randomUUID()
const lab = await startLab(image!, task, { memoryMb: 384, cpus: 1 })
try {
  const run = (...a: string[]) =>
    execFileSync("git", a, { cwd: root, encoding: "utf8" }).trim()
  run("init", "-q")
  await mkdir(path.join(root, "lib"))
  await mkdir(path.join(root, "tests"))
  const file = "lib/value.ts",
    test = "tests/value.test.ts"
  await writeFile(path.join(root, file), "export const value=10\n")
  await writeFile(path.join(root, "tests/setup-env.mjs"), "")
  await writeFile(
    path.join(root, test),
    "import assert from 'node:assert/strict';import {value} from '../lib/value';assert.equal(value,27)\n"
  )
  run("add", ".")
  run(
    "-c",
    "user.name=Fixture",
    "-c",
    "user.email=fixture@example.test",
    "commit",
    "-qm",
    "base"
  )
  const base = run("rev-parse", "HEAD")
  run("clone", "-q", "--bare", ".", "versions.git")
  const job = () => ({ revision: base, id: randomUUID(), files: [file] })
  const a = await editRevision(job(), base, { path: file, before: "10", after: "12" }),
    b = await editRevision(job(), base, { path: file, before: "10", after: "15" })
  const conflict = await integrateRevision(a, b, [file])
  assert.equal(conflict.conflicts?.length, 1)
  const restore = (c: string) => loadCommit(lab, c)
  assert.equal((await verifyIntegrated(lab, a, restore, [test])).ok, false)
  const chosen = await integrateRevision(
    a,
    b,
    [file],
    [{ path: file, text: "export const value=12+15\n" }]
  )
  assert(chosen.commit)
  const check = await verifyIntegrated(lab, chosen.commit, restore, [test])
  assert(check.ok, check.output)
  console.log(
    "PASS: real network-isolated lab, failing affected test before resolution, same affected test passed on integrated revision",
    chosen.commit
  )
} finally {
  await stopLab(lab)
  await rm(root, { recursive: true, force: true })
}
