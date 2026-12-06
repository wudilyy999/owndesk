import type { PersonalRun, PersonalSuite } from "./personal-suite"
import type { Candidate, Improvement } from "./store"

export type PersonalSummary = {
  passed: boolean
  quality: number
  humanInterventions: number
  costMicros: number | null
  durationMs: number
}
export type PersonalComparison = {
  suiteId: string
  baseline: PersonalRun
  candidate: PersonalRun
  baselineSummary: PersonalSummary
  candidateSummary: PersonalSummary
  priority: "quality" | "cost" | "speed"
  decision: "improved" | "unchanged" | "regressed" | "incomparable"
}

export function summarizePersonalRun(
  suite: PersonalSuite,
  run: PersonalRun
): PersonalSummary {
  const expected = new Set(suite.cases.map((test) => test.id))
  const required = suite.cases.flatMap((test) => [
    ...test.checks
      .filter((check) => check.required)
      .map((check) => `${test.id}:${check.name}`),
    ...(test.preview ? [`${test.id}:date filter in delivered preview`] : []),
  ])
  const received = run.results.flatMap((result) =>
    result.checks
      .filter((check) => check.required && check.passed)
      .map((check) => `${result.caseId}:${check.name}`)
  )
  const checks = run.results.flatMap((result) => result.checks)
  return {
    passed:
      run.suiteId === suite.id &&
      run.results.length === expected.size &&
      new Set(run.results.map((r) => r.caseId)).size === expected.size &&
      run.results.every((r) => expected.has(r.caseId) && r.status === "completed") &&
      required.every((key) => received.includes(key)) &&
      run.results.every((result) =>
        result.checks.filter((check) => check.required).every((check) => check.passed)
      ),
    quality: checks.length
      ? checks.filter((check) => check.passed).length / checks.length
      : 0,
    humanInterventions: run.results.reduce(
      (n, result) => n + result.humanInterventions,
      0
    ),
    costMicros: run.results.some((result) => result.costMicros === null)
      ? null
      : run.results.reduce((n, result) => n + result.costMicros!, 0),
    durationMs: run.results.reduce((n, result) => n + result.durationMs, 0),
  }
}

// Correctness gates selection. An unknown price is never treated as zero.
export function comparePersonalRuns(
  suite: PersonalSuite,
  baseline: PersonalRun,
  candidate: PersonalRun,
  priority: PersonalComparison["priority"] = "quality"
): PersonalComparison {
  const a = summarizePersonalRun(suite, baseline),
    b = summarizePersonalRun(suite, candidate)
  let decision: PersonalComparison["decision"] = "unchanged"
  if (baseline.suiteId !== candidate.suiteId || baseline.model !== candidate.model)
    decision = "incomparable"
  else if (!b.passed) decision = "regressed"
  else if (!a.passed) decision = "improved"
  else {
    const quality = b.quality - a.quality
    const human = a.humanInterventions - b.humanInterventions
    const cost =
      a.costMicros !== null && b.costMicros !== null ? a.costMicros - b.costMicros : 0
    const speed = a.durationMs - b.durationMs
    const differences =
      priority === "cost"
        ? [cost, quality, human]
        : priority === "speed"
          ? [speed, quality, human]
          : [quality, human]
    const first = differences.find((value) => value !== 0) ?? 0
    decision = first > 0 ? "improved" : first < 0 ? "regressed" : "unchanged"
  }
  return {
    suiteId: suite.id,
    baseline,
    candidate,
    baselineSummary: a,
    candidateSummary: b,
    priority,
    decision,
  }
}

export function candidateEligible(
  improvement: Improvement,
  candidate?: Candidate
): candidate is Candidate & {
  commit: string
  versionId: string
  evaluation: NonNullable<Candidate["evaluation"]>
} {
  if (!candidate?.evaluation?.passed || !candidate.commit || !candidate.versionId)
    return false
  if (
    improvement.manualRevision &&
    candidate.claim !== improvement.manualRevision.request
  )
    return false
  if (!improvement.personalEvaluation) return true
  const report = candidate.evaluation.personal,
    baseline = improvement.personalEvaluation.baseline
  return (
    !!report &&
    !!baseline?.finishedAt &&
    report.suiteId === baseline.suiteId &&
    report.candidate.model === baseline.model &&
    report.candidate.source === candidate.commit &&
    report.baseline.source === improvement.baseCommit &&
    report.candidateSummary.passed &&
    ["improved", "unchanged"].includes(report.decision)
  )
}
