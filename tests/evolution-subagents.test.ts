import { test } from "node:test"
import assert from "node:assert/strict"
import { mkdtemp, rm } from "node:fs/promises"
import path from "node:path"
import os from "node:os"
import { randomUUID } from "node:crypto"
import { childTeam, type ChildJob } from "@/lib/evolution/subagents"
import { openLabJournal } from "@/lib/evolution/journal"
test("closing a child leaves its sibling running; finishing the parent drains workers and a torn receipt is not replayed", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "owndesk-child-receipts-"))
  const calls: string[] = []
  const jobs: ChildJob[] = []
  const task = randomUUID()
  const revision = "a".repeat(40)
  const spec = {
    role: "explorer" as const,
    brief: "Locate the renderer",
    files: ["lib/report.ts"],
  }
  const team = childTeam(
    task,
    jobs,
    async (j, s) => {
      calls.push(j.id)
      return new Promise((_, reject) =>
        s.addEventListener("abort", () => reject(s.reason), { once: true })
      )
    },
    undefined,
    dir
  )
  try {
    const a = await team.spawn(spec, revision),
      b = await team.spawn(spec, revision)
    await assert.rejects(team.spawn({ ...spec, files: ["../.env"] }, revision))
    assert.equal((await team.close(a)).status, "cancelled")
    assert.equal((await team.list()).find((x) => x.id === b.id)?.status, "running")
    await team[Symbol.asyncDispose]()
    assert.equal((await team.wait(b)).status, "cancelled")
    const orphan = { ...spec, revision, id: randomUUID() }
    jobs.push(orphan)
    await (await openLabJournal(task, "subagent", orphan.id, [], dir)).begin()
    const reopened = childTeam(
      task,
      jobs,
      async () => {
        throw Error("unexpected model call")
      },
      undefined,
      dir
    )
    assert.equal((await reopened.wait(orphan)).status, "interrupted")
    assert.equal((await reopened.wait(a)).status, "cancelled")
    assert.equal(calls.length, 2)
  } finally {
    await team[Symbol.asyncDispose]()
    await rm(dir, { recursive: true, force: true })
  }
})
