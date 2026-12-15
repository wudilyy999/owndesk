import { redactSecrets } from "@/lib/redact-secrets"
import path from "node:path"
import { readFile, realpath } from "node:fs/promises"
import { isDeepStrictEqual } from "node:util"
import { and, eq, isNull } from "drizzle-orm"
import { db, pool } from "@/db"
import { artifactCorrections as corrections } from "@/db/schema"
import { artifactDir } from "@/lib/env"
import { HttpError } from "@/lib/errors"
import { evolutionEnabled } from "./store"
import { recordWeakness } from "./weaknesses"
import {
  applyRule,
  correctionInput,
  correctionLimit,
  evaluateRule,
  inferRules,
  supportedCorrection,
  type Rule,
} from "./correction-rules"

export async function sourceArtifact(owner: string, id: string) {
  const {
    rows: [row],
  } = await pool.query<{
    id: string
    task: string
    agent: string
    name: string
    storage: string
    size: number
  }>(
    `SELECT f.id,t.id AS task,t.agent_id AS agent,f.name,f.storage_path AS storage,f.size FROM artifacts f JOIN tasks t ON t.id=f.task_id WHERE f.id=$1 AND t.owner_id=$2 AND t.status='completed' AND t.config_snapshot->>'runtime' IS DISTINCT FROM 'fixture' AND NOT t.config_snapshot ? 'lifeSession'`,
    [id, owner]
  )
  if (!row) throw new HttpError(404, "找不到已完成的成果")
  if (!supportedCorrection(row.name) || row.size > correctionLimit)
    throw new HttpError(422, "支持 1 MB 以内的 CSV、TXT 或 Markdown 成果")
  const location = await realpath(path.resolve(artifactDir, row.storage))
  if (!location.startsWith((await realpath(artifactDir)) + path.sep))
    throw new HttpError(409, "成果路径已变化")
  const bytes = await readFile(location)
  if (bytes.length !== Number(row.size)) throw new HttpError(409, "成果大小已变化")
  let text: string
  try {
    text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes)
  } catch {
    throw new HttpError(422, "请使用 UTF-8 文本文件")
  }
  return { ...row, text }
}

export async function saveCorrection(
  owner: string,
  id: string,
  artifact: string,
  raw: unknown,
  choice: number,
  recurring: boolean
) {
  const source = await sourceArtifact(owner, artifact)
  const example = correctionInput.parse(raw)
  const rule = inferRules(source.name, source.text, example)[choice]
  if (!rule || (rule.kind === "cell" && recurring))
    throw new HttpError(422, "请选择已核对的长期做法")
  const scope = JSON.stringify({ file: source.name, rule })
  if (redactSecrets(scope) !== scope) throw new HttpError(422, "请移除更正中的密钥")
  const result = applyRule(source.text, rule)
  if (!result.changes) throw new HttpError(422, "原件已符合要求")
  const evaluation = evaluateRule(rule, result.changes)
  if (recurring && !(await evolutionEnabled()))
    throw new HttpError(409, "请先在设置中开启自我改进")
  const [row] = await db
    .insert(corrections)
    .values({
      id,
      ownerId: owner,
      agentId: source.agent,
      artifactId: artifact,
      fileName: source.name,
      rule,
      evaluation,
      recurring,
    })
    .onConflictDoNothing()
    .returning()
  if (row) return row
  const [previous] = await db
    .select()
    .from(corrections)
    .where(and(eq(corrections.ownerId, owner), eq(corrections.id, id)))
  if (
    previous &&
    !previous.revokedAt &&
    previous.artifactId === artifact &&
    previous.recurring === recurring &&
    isDeepStrictEqual(previous.rule, rule)
  )
    return previous
  throw new HttpError(409, "该助手已有同名文件的做法，请先在个人做法里撤销旧规则")
}

export async function revokeCorrection(owner: string, id: string) {
  const [row] = await db
    .update(corrections)
    .set({ revokedAt: new Date() })
    .where(
      and(
        eq(corrections.id, id),
        eq(corrections.ownerId, owner),
        isNull(corrections.revokedAt)
      )
    )
    .returning({ id: corrections.id })
  if (!row) throw new HttpError(404, "做法已撤销或不存在")
}

export async function correctedFile(owner: string, ruleId: string, id: string) {
  const {
    rows: [record],
  } = await pool.query<{ rule: Rule }>(
    `SELECT c.rule FROM artifact_corrections c
 WHERE c.id=$1 AND c.owner_id=$2 AND c.revoked_at IS NULL AND (c.artifact_id=$3 OR EXISTS(
   SELECT 1 FROM artifact_correction_checks k WHERE k.correction_id=c.id AND k.artifact_id=$3 AND k.outcome='recurred'))`,
    [ruleId, owner, id]
  )
  if (!record) throw new HttpError(404, "做法已撤销或不存在")
  const source = await sourceArtifact(owner, id)
  return { name: source.name, content: applyRule(source.text, record.rule).text }
}

// Only the task's frozen rules participate. A later revocation wins over a
// delayed scan; each (rule, artifact) can produce one long-term observation.
export async function monitorCorrections() {
  if (!(await evolutionEnabled())) return 0
  const { rows } = await pool.query<{
    id: string
    owner: string
    agent: string
    task: string
    artifact: string
    rule: Rule
  }>(`
  SELECT c.id,c.owner_id AS owner,c.agent_id AS agent,t.id AS task,f.id AS artifact,c.rule
  FROM artifact_corrections c JOIN tasks t ON t.owner_id=c.owner_id AND t.agent_id=c.agent_id
    AND t.status='completed' AND t.config_snapshot->'correctionIds' ? c.id
  JOIN artifacts f ON f.task_id=t.id AND f.name=c.file_name
  WHERE c.recurring AND c.revoked_at IS NULL AND c.artifact_id<>f.id
    AND NOT EXISTS(SELECT 1 FROM artifact_correction_checks k WHERE k.correction_id=c.id AND k.artifact_id=f.id)
  ORDER BY f.created_at,f.id LIMIT 32`)
  let recorded = 0
  for (const row of rows) {
    let outcome: string
    try {
      const source = await sourceArtifact(row.owner, row.artifact)
      outcome = applyRule(source.text, row.rule).changes ? "recurred" : "matched"
    } catch (error) {
      if (
        !(error instanceof HttpError) &&
        (error as NodeJS.ErrnoException).code !== "ENOENT"
      )
        throw error
      outcome = "unverified"
    }
    if (outcome === "recurred") {
      const symptom =
        row.rule.kind === "formula"
          ? "A delivered CSV failed the owner’s learned arithmetic rule."
          : "An old expression returned in a delivered document."
      await recordWeakness({
        ownerId: row.owner,
        agentId: row.agent,
        component: "deliverables",
        symptom,
        source: { kind: "task", id: row.task },
      })
    }
    const inserted = await pool.query(
      `INSERT INTO artifact_correction_checks(correction_id,artifact_id,outcome)
     SELECT id,$2,$3 FROM artifact_corrections WHERE id=$1 AND revoked_at IS NULL ON CONFLICT DO NOTHING`,
      [row.id, row.artifact, outcome]
    )
    recorded += inserted.rowCount ?? 0
  }
  return recorded
}

export async function correctionHistory(owner: string, artifact?: string) {
  const { rows } = await pool.query<{
    id: string
    artifact_id: string
    file_name: string
    agent: string
    rule: Rule
    recurring: boolean
    created_at: Date
    revoked_at: Date | null
    changes: number
    before: number
    after: number
    checks: { artifact: string; outcome: string; at: string }[]
  }>(
    `
  SELECT c.id,c.artifact_id,c.file_name,a.name agent,c.rule,c.recurring,c.created_at,c.revoked_at,
    (c.evaluation->>'changes')::int changes,(c.evaluation->>'before')::int AS before,(c.evaluation->>'after')::int AS after,
    ARRAY(SELECT jsonb_build_object('artifact',k.artifact_id,'outcome',k.outcome,'at',k.created_at)
      FROM artifact_correction_checks k WHERE k.correction_id=c.id ORDER BY k.created_at DESC) checks
  FROM artifact_corrections c JOIN agents a ON a.id=c.agent_id WHERE c.owner_id=$1
    AND ($2::text IS NULL OR c.artifact_id=$2 OR EXISTS(SELECT 1 FROM artifact_correction_checks x WHERE x.correction_id=c.id AND x.artifact_id=$2))
  ORDER BY c.created_at DESC`,
    [owner, artifact ?? null]
  )
  return rows
}
