function readJsonAfter(prompt: string, marker: string) {
  const text = prompt.slice(prompt.indexOf(marker) + marker.length).trimStart()
  let depth = 0,
    quoted = false,
    escaped = false
  for (let i = 0; i < text.length; i++) {
    const char = text[i]
    if (quoted) {
      if (escaped) escaped = false
      else if (char === "\\") escaped = true
      else if (char === '"') quoted = false
      continue
    }
    if (char === '"') quoted = true
    else if (char === "{" || char === "[") depth++
    else if (char === "}" || char === "]") {
      depth--
      if (depth === 0) return JSON.parse(text.slice(0, i + 1))
    }
  }
  throw new Error("Synthetic input JSON incomplete")
}
// A deterministic local model fixture computes outputs from synthetic inputs, never answers.
export function personalFixtureFiles(prompt: string): Map<string, Buffer> {
  if (prompt.includes("Manual evaluation inputs: ")) {
    const rows = readJsonAfter(prompt, "Manual evaluation inputs: ") as {
      id: string
      unit: number
      quantity: number
    }[]
    return new Map([
      [
        "manual-report.json",
        Buffer.from(
          JSON.stringify({
            totals: rows.map((row) => ({ id: row.id, total: row.unit * row.quantity })),
          })
        ),
      ],
    ])
  }
  if (prompt.includes("Attachments: ")) {
    const quotes = readJsonAfter(prompt, "Attachments: ") as {
      supplier: string
      unit_price_cents: number
      quantity: number
      source: string
    }[]
    const rows = [
      "supplier,unit_price_cents,quantity,total_cents,source",
      ...quotes.map((q) =>
        [
          q.supplier,
          q.unit_price_cents,
          q.quantity,
          q.unit_price_cents * q.quantity,
          q.source,
        ].join(",")
      ),
    ]
    const cheapest = quotes.reduce((a, b) =>
      a.unit_price_cents <= b.unit_price_cents ? a : b
    )
    return new Map([
      ["comparison.csv", Buffer.from(rows.join("\n") + "\n")],
      [
        "explanation.txt",
        Buffer.from(
          `${cheapest.supplier} is cheaper. Sources: ${quotes.map((q) => q.source).join(", ")}`
        ),
      ],
    ])
  }
  if (prompt.includes("Note: ")) {
    const note = readJsonAfter(prompt, "Note: ")
    return new Map([
      [
        "followup.json",
        Buffer.from(
          JSON.stringify({
            calendar: [note.event],
            followups: [note.followup],
            sources: [note.followup.source],
          })
        ),
      ],
    ])
  }
  const request = prompt
    .split("synthetic request: ")[1]
    .split(". Write improvement.json")[0]
  const preview = readJsonAfter(prompt, "Preview inputs: ") as {
    date: string
    entries: { date: string; title: string }[]
  }
  return new Map([
    [
      "preview.html",
      Buffer.from(
        `<html><body><input type="date" id="date-filter"><ul id="entries">${preview.entries.map((entry) => `<li data-date="${entry.date}">${entry.title}</li>`).join("")}</ul><script>const filter=document.getElementById("date-filter");filter.addEventListener("change",()=>{for(const entry of document.querySelectorAll("#entries li"))entry.hidden=Boolean(filter.value && entry.dataset.date!==filter.value)})</script></body></html>`
      ),
    ],
    [
      "improvement.json",
      Buffer.from(
        JSON.stringify({
          request,
          acceptance: ["select one date", "exclude other dates"],
          rollout: {
            trial: "synthetic",
            onFailure: "rollback",
            preserve: ["tasks", "files"],
          },
          evidence: ["preview", "independent checks"],
        })
      ),
    ],
  ])
}
