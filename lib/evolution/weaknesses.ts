import { createHash } from "node:crypto"
import { pool } from "@/db"
import { HttpError } from "@/lib/errors"
import { evolutionEnabled, readImprovement } from "./store"
import { createImprovement } from "./improvements"
import { redactSecrets } from "@/lib/redact-secrets"

export type Weakness = {
  id: string
  ownerId: string
  agentId: string
  component: string
  symptom: string
  sources: { id: string; kind: "task" | "correction"; at: string }[]
  status: "open" | "proposed" | "dismissed"
  cycle: number
  improvementId?: string
  previousImprovements: string[]
  createdAt: string
  updatedAt: string
}
const prefix = "evolution.weakness."
export async function listWeaknesses(
  ownerId: string,
  agentId?: string
): Promise<Weakness[]> {
  const rows = (
    await pool.query("SELECT value FROM settings WHERE key LIKE 'evolution.weakness.%'")
  ).rows
  return rows
    .map((row) => JSON.parse(row.value) as Weakness)
    .filter(
      (issue) => issue.ownerId === ownerId && (!agentId || issue.agentId === agentId)
    )
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
}
export async function recordWeakness(input: {
  ownerId: string
  agentId: string
  component: string
  symptom: string
  source: { id: string; kind: "task" | "correction" }
  issueId?: string
}) {
  const identity = createHash("sha1")
    .update(
      `${input.ownerId}\0${input.agentId}\0${input.component}\0${input.symptom.trim().toLowerCase().replace(/\s+/g, " ")}`
    )
    .digest("hex")
  const id = input.issueId ?? identity,
    key = prefix + id
  const client = await pool.connect()
  try {
    await client.query("BEGIN")
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [key])
    const row = (
      await client.query("SELECT value FROM settings WHERE key=$1 FOR UPDATE", [key])
    ).rows[0]
    const now = new Date().toISOString()
    const issue: Weakness = row
      ? JSON.parse(row.value)
      : {
          id,
          ownerId: input.ownerId,
          agentId: input.agentId,
          component: input.component,
          symptom: redactSecrets(input.symptom),
          sources: [],
          status: "open",
          cycle: 1,
          previousImprovements: [],
          createdAt: now,
          updatedAt: now,
        }
    if (
      issue.ownerId !== input.ownerId ||
      issue.agentId !== input.agentId ||
      (input.issueId && !row)
    )
      throw new HttpError(404, "Improvement issue not found")
    if (
      issue.sources.some(
        (source) => source.id === input.source.id && source.kind === input.source.kind
      )
    ) {
      await client.query("COMMIT")
      return issue
    }
    if (issue.improvementId) {
      const prior = (
        await client.query("SELECT value FROM settings WHERE key=$1", [
          `evolution.improvement.${issue.improvementId}`,
        ])
      ).rows[0]
      if (prior && JSON.parse(prior.value).adoption?.outcome === "healthy") {
        issue.previousImprovements.push(issue.improvementId)
        delete issue.improvementId
        issue.status = "open"
        issue.cycle++
      }
    }
    issue.sources.push({ ...input.source, at: now })
    issue.updatedAt = now
    await client.query(
      "INSERT INTO settings(key,value,updated_at) VALUES($1,$2,now()) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=now()",
      [key, JSON.stringify(issue)]
    )
    await client.query("COMMIT")
    return issue
  } catch (error) {
    await client.query("ROLLBACK")
    throw error
  } finally {
    client.release()
  }
}

// Read existing terminal tasks; never starts a model call or replays an external effect.
export async function collectWeaknesses() {
  if (!(await evolutionEnabled())) return 0
  const key = "evolution.issue-cursor"
  const cursorRow = (await pool.query("SELECT value FROM settings WHERE key=$1", [key]))
    .rows[0]
  const cursor = cursorRow ? JSON.parse(cursorRow.value) : null
  const rows = (
    await pool.query(
      `SELECT t.id,t.owner_id,t.agent_id,t.updated_at::text AS at,t.error,
       COALESCE((SELECT kind FROM task_actions WHERE task_id=t.id AND status IN ('failed','unknown') ORDER BY segment_no DESC,action_no DESC LIMIT 1),'runtime') AS component
     FROM tasks t WHERE status='failed' AND source<>'improvement' AND NOT config_snapshot ? 'lifeSession'
       AND ($1::timestamptz IS NULL OR (updated_at,id)>($1::timestamptz,$2::text)) ORDER BY updated_at,id LIMIT 100`,
      [cursor?.at ?? null, cursor?.id ?? null]
    )
  ).rows
  for (const row of rows) {
    const error = String(row.error ?? "task execution failed")
      .split("\n")[0]
      .replace(/https?:\/\/\S+/g, "[address]")
      .replace(/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}/gi, "[id]")
      .replace(/\b\d+\b/g, "[number]")
      .slice(0, 200)
    await recordWeakness({
      ownerId: row.owner_id,
      agentId: row.agent_id,
      component: row.component,
      symptom: error,
      source: { id: row.id, kind: "task" },
    })
    await pool.query(
      "INSERT INTO settings(key,value,updated_at) VALUES($1,$2,now()) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=now()",
      [key, JSON.stringify({ at: row.at, id: row.id })]
    )
  }
  return rows.length
}

export async function decideWeakness(
  ownerId: string,
  id: string,
  action: "start" | "dismiss"
) {
  const issue = (await listWeaknesses(ownerId)).find((item) => item.id === id)
  if (!issue) throw new HttpError(404, "Improvement issue not found")
  if (action === "dismiss") {
    const result = await pool.query(
      "UPDATE settings SET value=jsonb_set(value::jsonb,'{status}',$2::jsonb)::text,updated_at=now() WHERE key=$1 RETURNING value",
      [prefix + id, JSON.stringify("dismissed")]
    )
    return JSON.parse(result.rows[0].value) as Weakness
  }
  if (issue.improvementId && (await readImprovement(issue.improvementId))) return issue
  const objective = await createImprovement(
    ownerId,
    issue.agentId,
    {
      title: `修复 ${issue.component}`.slice(0, 60),
      request: `Improve ${issue.component}: ${issue.symptom}. Reproduce with synthetic inputs and fix the underlying behavior. Prior private task/chat contents are not included.`,
      checklist: [
        "A synthetic reproduction of the reported issue succeeds",
        "Previously working tasks and held-out personal cases remain correct",
      ],
      budget: {},
      personalEvaluation: { priority: "quality" },
    },
    `weakness:${id}:${issue.cycle}`
  )
  const changed = await pool.query(
    "UPDATE settings SET value=jsonb_set(jsonb_set(value::jsonb,'{status}',$2::jsonb),'{improvementId}',$3::jsonb)::text,updated_at=now() WHERE key=$1 AND (value::jsonb->>'cycle')::int=$4 RETURNING value",
    [prefix + id, JSON.stringify("proposed"), JSON.stringify(objective.id), issue.cycle]
  )
  if (!changed.rowCount)
    throw new HttpError(409, "问题记录已变化，请刷新后查看已生成的改进")
  return JSON.parse(changed.rows[0].value) as Weakness
}
