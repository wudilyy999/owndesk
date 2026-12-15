import { redactSecrets } from "@/lib/redact-secrets"
import { randomUUID } from "node:crypto"
import { db } from "@/db"
import { artifactCorrections, settings } from "@/db/schema"
import { and, eq, isNull } from "drizzle-orm"
import { setTimeout as delay } from "node:timers/promises"
import {
  checkPersonalFiles,
  createPersonalSuite,
  type PersonalCase,
  type PersonalRun,
  type PersonalSuite,
} from "./personal-suite"
import type { CandidateStack, CandidateSession } from "./evaluator"
import { startReviewBrowser } from "./browser"
import { HttpError } from "@/lib/errors"

type SuiteStore = Pick<typeof db, "insert" | "select">
const suiteKey = (id: string) => `evolution.suite.${id}`
export async function ensurePersonalSuite(
  id: string,
  ownerId: string,
  agentId: string,
  store: SuiteStore = db
) {
  const suite = createPersonalSuite()
  const learned = await store
    .select({ evaluation: artifactCorrections.evaluation })
    .from(artifactCorrections)
    .where(
      and(
        eq(artifactCorrections.ownerId, ownerId),
        eq(artifactCorrections.agentId, agentId),
        eq(artifactCorrections.recurring, true),
        isNull(artifactCorrections.revokedAt)
      )
    )
  for (const row of learned) suite.cases.push(...row.evaluation.cases)
  await store
    .insert(settings)
    .values({
      key: suiteKey(id),
      value: JSON.stringify({ ownerId, suite }),
      updatedAt: new Date(),
    })
    .onConflictDoNothing()
  return readPersonalSuite(id, ownerId, store)
}
export async function readPersonalSuite(
  id: string,
  ownerId: string,
  store: SuiteStore = db
): Promise<PersonalSuite> {
  const [row] = await store
    .select({ value: settings.value })
    .from(settings)
    .where(eq(settings.key, suiteKey(id)))
  if (!row) throw new HttpError(404, "Personal suite not found")
  const value = JSON.parse(row.value)
  if (value.ownerId !== ownerId) throw new HttpError(404, "Personal suite not found")
  return value.suite
}

export async function appendManualCases(
  id: string,
  ownerId: string,
  cases: PersonalCase[],
  scope: string
) {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select({ value: settings.value })
      .from(settings)
      .where(eq(settings.key, suiteKey(id)))
      .for("update")
    if (!row) throw new HttpError(404, "Personal suite not found")
    const value = JSON.parse(row.value) as { ownerId: string; suite: PersonalSuite }
    if (value.ownerId !== ownerId) throw new HttpError(404, "Personal suite not found")
    if (value.suite.manualScope !== scope) {
      value.suite = {
        ...value.suite,
        id: randomUUID(),
        manualScope: scope,
        cases: [
          ...value.suite.cases.filter((test) => test.family !== "manual"),
          ...cases,
        ],
      }
      await tx
        .update(settings)
        .set({ value: JSON.stringify(value), updatedAt: new Date() })
        .where(eq(settings.key, suiteKey(id)))
    }
    return value.suite
  })
}

type Session = Pick<CandidateSession, "request">
type TaskState = {
  id: string
  status: string
  error?: string | null
  requests: { kind: string; payload?: { reason?: string; question?: string } }[]
  loadedManualIds: string[]
  artifacts: { id: string; name: string }[]
}

export async function checkPersonalPreview(
  stack: CandidateStack,
  test: PersonalCase,
  html?: Buffer
) {
  let passed = false,
    detail = "preview file missing"
  if (html) {
    const browser = await startReviewBrowser(stack)
    try {
      const context = await browser.browser.newContext({
        serviceWorkers: "block",
        acceptDownloads: false,
      })
      await context.route("**/*", (route) => route.abort())
      await context.routeWebSocket("**/*", (route) => route.close())
      const page = await context.newPage()
      page.setDefaultTimeout(5000)
      await page.setContent(html.toString("utf8"), {
        waitUntil: "domcontentloaded",
        timeout: 10000,
      })
      const expected = test.preview!,
        entries = page.locator("#entries li:visible")
      const titles = () =>
        entries
          .allTextContents()
          .then((titles) => titles.map((title) => title.trim()).sort())
      const all = expected.entries.map((entry) => entry.title).sort()
      const initial = await titles()
      await page.locator("#date-filter").fill(expected.date)
      await page.locator("#date-filter").dispatchEvent("change")
      const filtered = await titles()
      await page.locator("#date-filter").fill("")
      await page.locator("#date-filter").dispatchEvent("change")
      const restored = await titles()
      passed =
        JSON.stringify(initial) === JSON.stringify(all) &&
        JSON.stringify(filtered) ===
          JSON.stringify(
            expected.entries
              .filter((entry) => entry.date === expected.date)
              .map((entry) => entry.title)
              .sort()
          ) &&
        JSON.stringify(restored) === JSON.stringify(all)
      detail = passed
        ? "independent Chromium verified initial, filtered and restored entries"
        : "delivered preview did not filter and restore the expected entries"
      await context.close()
    } catch (error) {
      detail = error instanceof Error ? error.message : String(error)
    } finally {
      await browser.close()
    }
  }
  return { name: "date filter in delivered preview", required: true, passed, detail }
}

async function evaluateCase(
  test: PersonalCase,
  input: {
    suite: PersonalSuite
    stack: CandidateStack
    session: Session
    cancelled: () => Promise<boolean>
    manualId?: string
  }
) {
  const gateway = input.stack.gateway!,
    beforeRequests = gateway.requests(),
    started = performance.now()
  const submitted = await input.session.request("POST", "/api/tasks", {
    agentId: input.stack.agentIds[0],
    goal: test.prompt,
    clientRequestId: `personal:${input.suite.id}:${test.id}`,
    workstationAccess: "unattended",
    completionContract: { requireHumanReview: false },
    budget: {},
    ...(input.manualId ? { manualId: input.manualId } : {}),
  })
  if (!submitted.ok) throw new Error(`Personal task admission HTTP ${submitted.status}`)
  const { taskId } = (await submitted.json()) as { taskId: string }
  let state: TaskState | undefined
  const deadline = Date.now() + 5 * 60_000
  let blocked = false
  try {
    for (;;) {
      if (await input.cancelled()) throw new Error("Personal evaluation cancelled")
      const response = await input.session.request("GET", `/api/tasks/${taskId}`)
      if (!response.ok) throw new Error(`Personal task HTTP ${response.status}`)
      state = (await response.json()) as TaskState
      if (["completed", "failed", "cancelled"].includes(state.status)) break
      if (
        ["waiting_user", "waiting_human", "needs_review"].includes(state.status) ||
        Date.now() >= deadline
      ) {
        blocked = true
        break
      }
      await delay(250)
    }
    const durationMs = Math.round(performance.now() - started),
      usage = await gateway.usage(beforeRequests)
    const files = new Map<string, Buffer>()
    const artifacts: { id: string; name: string; bytes: number; content: string }[] = []
    for (const file of state.artifacts) {
      if (
        !test.checks.some((check) => check.file === file.name) &&
        !(test.preview && file.name === "preview.html")
      )
        continue
      const response = await input.session.request("GET", `/api/artifacts/${file.id}`)
      if (!response.ok) throw new Error(`Personal artifact HTTP ${response.status}`)
      const bytes = Buffer.from(await response.arrayBuffer())
      if (bytes.length > 128 * 1024)
        throw new Error("Personal evaluation artifact exceeds the reading window")
      artifacts.push({
        id: file.id,
        name: file.name,
        bytes: bytes.length,
        content: bytes.toString("utf8"),
      })
      // Duplicate output names cannot supply contradictory results to different checks.
      if (artifacts.filter((item) => item.name === file.name).length > 1)
        files.delete(file.name)
      else files.set(file.name, bytes)
    }
    return {
      caseId: test.id,
      taskId,
      status: blocked
        ? ("blocked" as const)
        : state.status === "completed"
          ? ("completed" as const)
          : ("failed" as const),
      ...(state.status !== "completed"
        ? {
            failure: redactSecrets(
              String(
                state.error ??
                  state.requests.at(-1)?.payload?.reason ??
                  state.requests.at(-1)?.payload?.question ??
                  state.status
              )
            ).slice(0, 2000),
          }
        : {}),
      checks: [
        ...checkPersonalFiles(test, files),
        ...(test.preview
          ? [await checkPersonalPreview(input.stack, test, files.get("preview.html"))]
          : []),
        ...(input.manualId
          ? [
              {
                name: "selected manual loaded",
                required: true,
                passed: state.loadedManualIds.includes(input.manualId),
                detail: "verified from task tool receipt",
              },
            ]
          : []),
      ],
      artifacts,
      humanInterventions: state.requests.filter((request) =>
        [
          "question",
          "takeover",
          "review",
          "usage",
          "secret",
          "budget",
          "approval",
        ].includes(request.kind)
      ).length,
      costMicros: usage.costMicros,
      durationMs,
    }
  } finally {
    if (!state || !["completed", "failed", "cancelled"].includes(state.status)) {
      const stopped = await input.session.request(
        "POST",
        `/api/tasks/${taskId}/cancel`,
        {}
      )
      if (!stopped.ok)
        throw new Error(`Personal task cancellation HTTP ${stopped.status}`)
    }
  }
}

// Serial tasks keep workstation ownership, task identity and cost receipts on the real path.
export async function runPersonalSuite(input: {
  suite: PersonalSuite
  stack: CandidateStack
  session: Session
  model: string
  source: string
  variant?: string
  manualId?: string
  cancelled: () => Promise<boolean>
  save: (run: PersonalRun) => Promise<void>
  previous?: PersonalRun
  log: (line: string) => void
}) {
  const compatible =
    input.previous?.suiteId === input.suite.id &&
    input.previous.model === input.model &&
    input.previous.source === input.source &&
    input.previous.variant === input.variant
  const run: PersonalRun = compatible
    ? structuredClone(input.previous!)
    : {
        suiteId: input.suite.id,
        model: input.model,
        source: input.source,
        ...(input.variant ? { variant: input.variant } : {}),
        results: [],
        startedAt: new Date().toISOString(),
        finishedAt: "",
      }
  run.results = run.results.filter((result) => result.status !== "blocked")
  for (const test of input.suite.cases) {
    if (run.results.some((result) => result.caseId === test.id)) continue
    const result = await evaluateCase(test, input)
    run.results.push(result)
    await input.save(run)
    input.log(
      `personal ${test.id}: ${result.status}, ${result.checks.filter((check) => check.passed).length}/${result.checks.length}${result.failure ? `: ${result.failure}` : ""}`
    )
  }
  run.finishedAt = new Date().toISOString()
  await input.save(run)
  return run
}
