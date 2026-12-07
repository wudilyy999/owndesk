import { candidateEligible } from "./comparison"
import type { Candidate, Improvement } from "./store"

export function selectedCandidate(improvement: Improvement) {
  return improvement.search
    ? improvement.candidates.find(
        (candidate) => candidate.roundNo === improvement.search!.selectedRound
      )
    : improvement.candidates.at(-1)
}
export function candidatePrevious(improvement: Improvement, candidate: Candidate) {
  return improvement.candidates
    .filter(
      (item) =>
        item.roundNo < candidate.roundNo &&
        item.commit &&
        (!improvement.search ||
          (item.roundNo >= improvement.search.startRound &&
            item.searchSlot === candidate.searchSlot))
    )
    .at(-1)
}
export function prepareCandidate(
  improvement: Improvement,
  roundNo: number,
  taskId: string,
  branch: string
) {
  const search = improvement.search
  if (
    search &&
    (search.completedAt || (improvement.feedback && improvement.candidates.length))
  ) {
    search.startRound = roundNo
    delete search.completedAt
    delete search.selectedRound
  }
  const recent = improvement.candidates
    .filter((item) => item.commit && (!search || item.roundNo >= search.startRound))
    .at(-1)
  const continuing =
    !search || (recent && (!recent.evaluation || recent.evaluationBlocked))
  const previous = continuing ? recent : undefined
  const resumeEvaluation = previous?.evaluationBlocked && !improvement.feedback
  const candidate: Candidate = {
    roundNo,
    branch,
    taskId,
    parent:
      previous?.files?.length === 0
        ? improvement.baseCommit
        : (previous?.commit ?? improvement.fork?.commit ?? improvement.baseCommit),
    phase: resumeEvaluation ? "evaluating" : "reforming",
    ...(search
      ? {
          searchSlot:
            continuing && recent ? recent.searchSlot : (recent?.searchSlot ?? 0) + 1,
        }
      : {}),
    ...(resumeEvaluation
      ? {
          commit: previous.commit,
          claim: previous.claim,
          files: previous.files,
          development: previous.development,
          personalRun: previous.personalRun,
        }
      : {}),
    feedback: improvement.feedback,
  }
  improvement.candidates.push(candidate)
  delete improvement.feedback
  improvement.status = "working"
  return candidate
}
function preference(a: Candidate, b: Candidate, improvement: Improvement) {
  const x = a.evaluation!.personal!.candidateSummary,
    y = b.evaluation!.personal!.candidateSummary
  const quality = y.quality - x.quality,
    human = x.humanInterventions - y.humanInterventions
  const cost =
    x.costMicros !== null && y.costMicros !== null ? x.costMicros - y.costMicros : 0
  const speed = x.durationMs - y.durationMs
  const priority = improvement.personalEvaluation!.priority
  const differences =
    priority === "cost"
      ? [cost, quality, human, speed]
      : priority === "speed"
        ? [speed, quality, human, cost]
        : [quality, human, cost, speed]
  return differences.find((d) => d !== 0) ?? a.roundNo - b.roundNo
}
// Every requested slot must finish; a passing first candidate never triggers an early adoption.
export function settleCandidateSearch(improvement: Improvement) {
  if (improvement.feedback) {
    improvement.status = "working"
    return
  }
  if (!improvement.search) {
    improvement.status = improvement.candidates.at(-1)?.evaluation?.passed
      ? "ready"
      : "working"
    return
  }
  const search = improvement.search,
    slots = new Map<number, Candidate>()
  for (const candidate of improvement.candidates)
    if (candidate.roundNo >= search.startRound && candidate.searchSlot)
      slots.set(candidate.searchSlot, candidate)
  const completed = [...slots.values()].filter(
    (candidate) =>
      candidate.phase === "done" && candidate.evaluation && !candidate.evaluationBlocked
  )
  if (completed.length !== search.candidateCount) {
    improvement.status = "working"
    return
  }
  search.completedAt = new Date().toISOString()
  const eligible = completed
    .filter((candidate) => candidateEligible(improvement, candidate))
    .sort((a, b) => preference(a, b, improvement))
  search.selectedRound = eligible[0]?.roundNo
  improvement.status = eligible.length ? "ready" : "working"
}
