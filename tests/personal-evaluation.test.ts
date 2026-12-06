import assert from "node:assert/strict"
import { test } from "node:test"
import {
  createPersonalSuite,
  publicPersonalCases,
  checkPersonalFiles,
  type PersonalRun,
} from "@/lib/evolution/personal-suite"
import { comparePersonalRuns, summarizePersonalRun } from "@/lib/evolution/comparison"
import { personalFixtureFiles } from "./helpers/personal-agent-fixture"

const suite = createPersonalSuite()
const run = (): PersonalRun => ({
  suiteId: suite.id,
  model: "local/test",
  source: "baseline",
  startedAt: "2026-12-06T00:00:00Z",
  finishedAt: "2026-12-06T00:01:00Z",
  results: suite.cases.map((c) => ({
    caseId: c.id,
    taskId: c.id,
    status: "completed",
    checks: [
      ...checkPersonalFiles(c, personalFixtureFiles(c.prompt)),
      ...(c.preview
        ? [
            {
              name: "date filter in delivered preview",
              required: true,
              passed: true,
              detail: "comparison fixture",
            },
          ]
        : []),
    ],
    artifacts: [],
    humanInterventions: 0,
    costMicros: 100,
    durationMs: 1000,
  })),
})

test("personal evaluation keeps distinct held-out inputs outside development briefs", () => {
  const visible = publicPersonalCases(suite)
  assert.equal(visible.length, 3)
  assert(
    suite.cases
      .filter((c) => c.split === "holdout")
      .every((c) => !JSON.stringify(visible).includes(c.prompt))
  )
  assert(visible.every((c) => !("checks" in c)))
  assert.notDeepEqual(suite.cases.slice(0, 3), suite.cases.slice(3))
})
test("personal evaluation independently verifies files and accepts semantically reordered CSV rows", () => {
  assert.equal(summarizePersonalRun(suite, run()).passed, true)
  const c = suite.cases.find((c) => c.family === "mail-comparison")!,
    files = personalFixtureFiles(c.prompt)
  const [header, ...rows] = files.get("comparison.csv")!.toString().trim().split("\n")
  files.set("comparison.csv", Buffer.from([header, ...rows.reverse()].join("\n")))
  assert(checkPersonalFiles(c, files).every((c) => c.passed))
  files.set("comparison.csv", Buffer.from([header, ...rows, rows[0]].join("\n")))
  assert.equal(checkPersonalFiles(c, files)[0].passed, false)
})
test("wrong totals, missing files and stale meeting offsets cannot pass", () => {
  const quote = suite.cases.find((c) => c.family === "mail-comparison")!,
    files = personalFixtureFiles(quote.prompt)
  const rows = files.get("comparison.csv")!.toString().split("\n"),
    row = rows[1].split(",")
  row[3] = String(Number(row[3]) + 1)
  rows[1] = row.join(",")
  files.set("comparison.csv", Buffer.from(rows.join("\n")))
  assert.equal(checkPersonalFiles(quote, files)[0].passed, false)
  assert(checkPersonalFiles(quote, new Map()).every((check) => !check.passed))
  const meeting = suite.cases.find((c) => c.family === "meeting-followup")!,
    eventFiles = personalFixtureFiles(meeting.prompt)
  eventFiles.set(
    "followup.json",
    Buffer.from(eventFiles.get("followup.json")!.toString().replace("+08:00", "Z"))
  )
  assert.equal(checkPersonalFiles(meeting, eventFiles)[0].passed, false)
})
test("a cheaper or faster failing candidate is rejected including failures on held-out tasks", () => {
  const a = run(),
    b = run()
  b.results.find((r) => r.caseId.endsWith("holdout"))!.checks[0].passed = false
  for (const result of b.results) {
    result.costMicros = 0
    result.durationMs = 1
  }
  for (const priority of ["quality", "cost", "speed"] as const)
    assert.equal(comparePersonalRuns(suite, a, b, priority).decision, "regressed")
})
test("unknown cost stays unknown and never wins as a zero price", () => {
  const a = run(),
    b = run()
  for (const result of b.results) result.costMicros = null
  const c = comparePersonalRuns(suite, a, b, "cost")
  assert.equal(c.candidateSummary.costMicros, null)
  assert.equal(c.decision, "unchanged")
})
test("comparisons require the same model and complete nonduplicate suite", () => {
  const a = run(),
    b = run()
  b.model = "other/model"
  assert.equal(comparePersonalRuns(suite, a, b).decision, "incomparable")
  b.model = a.model
  b.results.pop()
  assert.equal(summarizePersonalRun(suite, b).passed, false)
  b.results.push(b.results[0])
  assert.equal(summarizePersonalRun(suite, b).passed, false)
})
test("owner priority chooses between valid quality, price and latency improvements", () => {
  const a = run(),
    b = run()
  b.results[0].checks.find((check) => !check.required)!.passed = false
  for (const result of b.results) {
    result.costMicros = 1
    result.durationMs = 1
  }
  assert.equal(comparePersonalRuns(suite, a, b, "quality").decision, "regressed")
  assert.equal(comparePersonalRuns(suite, a, b, "cost").decision, "improved")
  assert.equal(comparePersonalRuns(suite, a, b, "speed").decision, "improved")
})
