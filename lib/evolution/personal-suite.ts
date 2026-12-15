import { randomInt, randomUUID } from "node:crypto"
import { isDeepStrictEqual } from "node:util"
import { parseCsv } from "@/lib/artifact-checks"

export type PersonalCheck = {
  name: string
  file: string
  format: "json" | "csv" | "text" | "exact"
  path?: (string | number)[]
  equals: unknown
  required: boolean
}
export type PersonalCase = {
  id: string
  family:
    "mail-comparison" | "meeting-followup" | "evolution-plan" | "manual" | "correction"
  split: "development" | "holdout"
  prompt: string
  checks: PersonalCheck[]
  preview?: { date: string; entries: { date: string; title: string }[] }
}
export type PersonalSuite = {
  id: string
  revision: 1
  createdAt: string
  cases: PersonalCase[]
  manualScope?: string
}
export type PersonalResult = {
  caseId: string
  taskId: string
  status: "completed" | "failed" | "blocked"
  failure?: string
  checks: { name: string; required: boolean; passed: boolean; detail: string }[]
  artifacts: { id: string; name: string; bytes: number; content: string }[]
  humanInterventions: number
  costMicros: number | null
  durationMs: number
}
export type PersonalRun = {
  suiteId: string
  model: string
  source: string
  variant?: string
  results: PersonalResult[]
  startedAt: string
  finishedAt: string
}

// Answers remain in the trusted settings store. Each run sends only its synthetic inputs.
export function createPersonalSuite(): PersonalSuite {
  const cases: PersonalCase[] = []
  for (const split of ["development", "holdout"] as const) {
    const a = randomInt(1000, 2500),
      b = randomInt(2600, 4000),
      quantity = randomInt(2, 9)
    const sources = [randomUUID(), randomUUID()]
    const quotes = [
      { supplier: "Cedar", unit_price_cents: a, quantity, source: sources[0] },
      { supplier: "Maple", unit_price_cents: b, quantity, source: sources[1] },
    ]
    cases.push({
      id: `mail-${split}`,
      family: "mail-comparison",
      split,
      prompt: `Compare these synthetic email attachments. Write comparison.csv with columns supplier,unit_price_cents,quantity,total_cents,source and one row per supplier. Prices are integer cents, total=unit price*quantity. Also write explanation.txt naming the cheaper supplier and both source IDs. Do not send email or contact anyone. Attach your files to complete_task. Attachments: ${JSON.stringify(quotes)}`,
      checks: [
        {
          name: "quote totals and sources",
          file: "comparison.csv",
          format: "csv",
          equals: [
            ["supplier", "unit_price_cents", "quantity", "total_cents", "source"],
            ...quotes.map((q) => [
              q.supplier,
              String(q.unit_price_cents),
              String(quantity),
              String(q.unit_price_cents * quantity),
              q.source,
            ]),
          ],
          required: true,
        },
        {
          name: "explains comparison with citations",
          file: "explanation.txt",
          format: "text",
          equals: ["Cedar", ...sources],
          required: false,
        },
      ],
    })
    const date = `2027-01-${String(randomInt(10, 27)).padStart(2, "0")}`
    const source = randomUUID(),
      title = `Planning-${randomInt(100, 999)}`
    const event = {
      title,
      start: `${date}T09:00:00+08:00`,
      end: `${date}T09:30:00+08:00`,
      timeZone: "Asia/Taipei",
    }
    const followup = {
      owner: "Alex",
      due: `${date}T17:00:00+08:00`,
      action: "send comparison",
      source,
    }
    cases.push({
      id: `meeting-${split}`,
      family: "meeting-followup",
      split,
      prompt: `Turn this synthetic meeting note into followup.json. It must contain calendar=[the event] and followups=[the action]. Preserve the exact time zone, offset, owner and source. Include sources=[source] for traceability. Do not create a real calendar event or send messages. Attach the file to complete_task. Note: ${JSON.stringify({ event, followup })}`,
      checks: [
        {
          name: "calendar time and zone",
          file: "followup.json",
          format: "json",
          path: ["calendar"],
          equals: [event],
          required: true,
        },
        {
          name: "assigned followup and source",
          file: "followup.json",
          format: "json",
          path: ["followups"],
          equals: [followup],
          required: true,
        },
        {
          name: "source index",
          file: "followup.json",
          format: "json",
          path: ["sources"],
          equals: [source],
          required: false,
        },
      ],
    })
    const request = `Add a date filter to diary-${randomInt(100, 999)}`
    const preview = {
      date,
      entries: [
        { date, title: `Entry-${randomInt(100, 999)}` },
        { date: "2027-02-01", title: `Other-${randomInt(100, 999)}` },
      ],
    }
    cases.push({
      id: `evolution-${split}`,
      family: "evolution-plan",
      split,
      prompt: `Prepare a concrete self-improvement plan for this synthetic request: ${request}. Write improvement.json with request (exact request), acceptance=["select one date", "exclude other dates"], rollout={trial:"synthetic",onFailure:"rollback",preserve:["tasks","files"]}, evidence=["preview","independent checks"]. This is an isolated development task: implement preview.html with input[type=date] id=date-filter and list id=entries containing one li per entry. Selecting a date shows only that date; clearing shows all. Start a local preview on your workstation and check it in the browser. Deliver both preview.html and improvement.json; actual production adoption remains with the outer updater. Preview inputs: ${JSON.stringify(preview)}`,
      preview,
      checks: [
        {
          name: "request retained",
          file: "improvement.json",
          format: "json",
          path: ["request"],
          equals: request,
          required: true,
        },
        {
          name: "observable acceptance",
          file: "improvement.json",
          format: "json",
          path: ["acceptance"],
          equals: ["select one date", "exclude other dates"],
          required: true,
        },
        {
          name: "trial rollback and data preservation",
          file: "improvement.json",
          format: "json",
          path: ["rollout"],
          equals: {
            trial: "synthetic",
            onFailure: "rollback",
            preserve: ["tasks", "files"],
          },
          required: true,
        },
        {
          name: "independent evidence required",
          file: "improvement.json",
          format: "json",
          path: ["evidence"],
          equals: ["preview", "independent checks"],
          required: false,
        },
      ],
    })
  }
  return { id: randomUUID(), revision: 1, createdAt: new Date().toISOString(), cases }
}

export function checkPersonalFiles(test: PersonalCase, files: Map<string, Buffer>) {
  return test.checks.map((check) => {
    const bytes = files.get(check.file)
    let passed = false,
      detail = "file missing"
    if (bytes) {
      try {
        const text = bytes.toString("utf8")
        let actual: unknown
        if (check.format === "json") {
          actual = JSON.parse(text)
          for (const key of check.path ?? [])
            actual = (actual as Record<string | number, unknown>)?.[key]
        } else if (check.format === "csv") {
          const rows = parseCsv(text.replace(/^\uFEFF/, ""))
          actual = [rows[0], ...rows.slice(1).sort((a, b) => a[0].localeCompare(b[0]))]
        } else if (check.format === "exact")
          actual = text.replaceAll("\r\n", "\n").replace(/\n$/, "")
        else actual = (check.equals as string[]).every((value) => text.includes(value))
        passed =
          check.format === "text"
            ? actual === true
            : isDeepStrictEqual(actual, check.equals)
        detail = passed ? "verified from artifact bytes" : "artifact content differs"
      } catch {
        detail = "artifact could not be parsed"
      }
    }
    return { name: check.name, required: check.required, passed, detail }
  })
}

export function publicPersonalCases(suite: PersonalSuite) {
  return suite.cases
    .filter((test) => test.split === "development")
    .map(({ id, family, prompt }) => ({ id, family, prompt }))
}
