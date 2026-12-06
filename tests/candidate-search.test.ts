import assert from "node:assert/strict"
import { test } from "node:test"
import {
  prepareCandidate,
  settleCandidateSearch,
  selectedCandidate,
} from "@/lib/evolution/candidate-search"
import { candidateEligible, comparePersonalRuns } from "@/lib/evolution/comparison"
import {
  createPersonalSuite,
  checkPersonalFiles,
  type PersonalRun,
} from "@/lib/evolution/personal-suite"
import type { Candidate, Improvement } from "@/lib/evolution/store"
import { personalFixtureFiles } from "./helpers/personal-agent-fixture"
const suite = createPersonalSuite()
function run(source: string, cost = 100): PersonalRun {
  return {
    suiteId: suite.id,
    model: "local/test",
    source,
    startedAt: "start",
    finishedAt: "finish",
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
      costMicros: cost,
      durationMs: 1000,
    })),
  }
}
function improvement(): Improvement {
  return {
    objectiveId: "search",
    ownerId: "owner",
    agentId: "agent",
    title: "filter",
    request: "filter",
    checklist: ["filter"],
    baseVersionId: "base",
    baseCommit: "base",
    search: { candidateCount: 2, startRound: 1 },
    personalEvaluation: {
      suiteKey: "search",
      priority: "quality",
      baseline: run("base"),
    },
    status: "working",
    candidates: [],
    createdAt: "",
    updatedAt: "",
  }
}
function complete(i: Improvement, c: Candidate, cost = 100, passed = true) {
  c.commit = "commit" + c.roundNo
  c.versionId = "version" + c.roundNo
  c.phase = "done"
  const r = run(c.commit, cost)
  if (!passed) r.results[0].checks[0].passed = false
  c.evaluation = {
    passed,
    stages: [],
    acceptance: [],
    startedAt: "",
    suiteRevision: "base",
    personal: comparePersonalRuns(suite, i.personalEvaluation!.baseline!, r),
  }
  settleCandidateSearch(i)
}
test("independent candidate branches wait for every requested candidate before selecting", () => {
  const i = improvement(),
    a = prepareCandidate(i, 1, "task1", "cand/one")
  complete(i, a)
  assert.equal(i.status, "working")
  assert.equal(selectedCandidate(i), undefined)
  const b = prepareCandidate(i, 2, "task2", "cand/two")
  assert.equal(b.parent, "base")
  assert.notEqual(b.branch, a.branch)
  assert.equal(b.searchSlot, 2)
  complete(i, b, 50)
  assert.equal(i.status, "ready")
  assert.equal(selectedCandidate(i)?.roundNo, 2)
  assert(candidateEligible(i, selectedCandidate(i)))
})
test("a cheaper failing candidate never replaces a passing earlier candidate", () => {
  const i = improvement(),
    a = prepareCandidate(i, 1, "task1", "a")
  complete(i, a)
  const b = prepareCandidate(i, 2, "task2", "b")
  complete(i, b, 0, false)
  assert.equal(selectedCandidate(i)?.roundNo, 1)
  assert.equal(candidateEligible(i, b), false)
})
test("interrupted evaluation resumes the exact source and receipts without consuming another slot", () => {
  const i = improvement(),
    a = prepareCandidate(i, 1, "task1", "a")
  a.commit = "pending"
  a.phase = "done"
  a.evaluationBlocked = "steps"
  a.personalRun = run("pending")
  const b = prepareCandidate(i, 2, "task2", "b")
  assert.equal(b.phase, "evaluating")
  assert.equal(b.commit, a.commit)
  assert.equal(b.searchSlot, a.searchSlot)
  assert.deepEqual(b.personalRun, a.personalRun)
  delete b.evaluationBlocked
  complete(i, b)
  assert.equal(selectedCandidate(i), undefined)
  const c = prepareCandidate(i, 3, "task3", "c")
  assert.equal(c.parent, "base")
  assert.equal(c.searchSlot, 2)
  complete(i, c)
  assert.equal(i.status, "ready")
})
test("model and source mismatches block selection and all failures preserve the archive for a new batch", () => {
  const i = improvement(),
    a = prepareCandidate(i, 1, "task1", "a")
  complete(i, a)
  a.evaluation!.personal!.candidate.model = "other"
  const b = prepareCandidate(i, 2, "task2", "b")
  complete(i, b, 0, false)
  assert.equal(i.status, "working")
  assert.equal(selectedCandidate(i), undefined)
  const c = prepareCandidate(i, 3, "task3", "c")
  assert.equal(i.search!.startRound, 3)
  assert.equal(c.parent, "base")
  assert.equal(i.candidates.length, 3)
})

test("an owner revision during evaluation blocks stale selection and restarts independent search", () => {
  const i = improvement(),
    a = prepareCandidate(i, 1, "task1", "a")
  complete(i, a)
  const b = prepareCandidate(i, 2, "task2", "b")
  i.feedback = "The owner requests a different behavior"
  complete(i, b)
  assert.equal(selectedCandidate(i), undefined)
  assert.equal(i.status, "working")
  const c = prepareCandidate(i, 3, "task3", "c")
  assert.equal(c.parent, "base")
  assert.equal(c.searchSlot, 1)
  assert.equal(i.search!.startRound, 3)
  assert(c.feedback)
})
