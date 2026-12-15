import { z } from "zod"
import type { PoolClient } from "pg"
import { pool } from "@/db"
import { squadInputSchema, type TaskInput } from "@/db/schema"
import { HttpError } from "@/lib/errors"
import { redactSecrets } from "@/lib/redact-secrets"
import { agentModel } from "@/lib/agent/snapshot"

const shared = z.object({
  id: z.uuid(),
  sharedNote: z.string().trim().max(4000),
  entryId: z.string().max(100).nullable(),
})
const create = squadInputSchema.extend(shared.shape)
const edit = shared.extend({ revision: z.number().int().positive() })
type Member = {
  id: string
  name: string
  role: string
  model: string | null
  position: number
}
type Team = {
  id: string
  name: string
  revision: number
  sharedNote: string
  entryId: string | null
  members: Member[]
}
export type Speaker = Pick<Member, "name" | "id" | "role"> & { model: string }
export type TeamSnapshot = {
  id: string
  name: string
  revision: number
  mode: "discuss" | "work"
  sharedNote: string
  project: { id: string; title: string; excerpt: string } | null
  assignee: Speaker
  lead: Speaker
  reviewer?: Speaker
}
export type TeamReport = {
  stage: "answer" | "review" | "summary"
  agentId: string
  name: string
  status: string
  text: string
  receipt?: string
}

export async function saveTeam(owner: string, raw: unknown, updating = false) {
  const input = updating ? edit.parse(raw) : create.parse(raw)
  if (redactSecrets(input.sharedNote) !== input.sharedNote)
    throw new HttpError(422, "请移除共享笔记里的密钥")
  const client = await pool.connect()
  try {
    await client.query("BEGIN")
    if (
      input.entryId &&
      !(
        await client.query(
          "SELECT 1 FROM library_entries WHERE id=$1 AND owner_id=$2 FOR SHARE",
          [input.entryId, owner]
        )
      ).rowCount
    )
      throw new HttpError(404, "资料不存在")
    if ("revision" in input) {
      const updated = await client.query(
        "UPDATE squads SET shared_note=$3,entry_id=$4,revision=revision+1 WHERE owner_id=$1 AND id=$2 AND revision=$5",
        [owner, input.id, input.sharedNote, input.entryId, input.revision]
      )
      if (!updated.rowCount) throw new HttpError(409, "团队资料已变化，请刷新后再试")
    } else {
      const ids = [...new Set(input.agentIds)]
      const agents = await client.query(
        "SELECT id FROM agents WHERE id=ANY($1::text[]) AND model IS DISTINCT FROM 'fixture/durable-report' FOR SHARE",
        [ids]
      )
      if (ids.length < 2 || ids.length !== agents.rowCount)
        throw new HttpError(422, "请至少选择两位不同的助手")
      const inserted = await client.query(
        "INSERT INTO squads(id,owner_id,name,shared_note,entry_id,created_at) VALUES($1,$2,$3,$4,$5,now()) ON CONFLICT DO NOTHING",
        [input.id, owner, input.name, input.sharedNote, input.entryId]
      )
      if (inserted.rowCount) {
        await client.query(
          "INSERT INTO squad_members(squad_id,agent_id,position) SELECT $1,id,i-1 FROM unnest($2::text[]) WITH ORDINALITY m(id,i)",
          [input.id, ids]
        )
        await client.query(
          "INSERT INTO threads(id,squad_id,title,active_at,created_at) VALUES($1,$1,$2,now(),now())",
          [input.id, input.name]
        )
      } else {
        const existing = (await teams(owner, input.id, client))[0]
        if (
          !existing ||
          existing.name !== input.name ||
          existing.sharedNote !== input.sharedNote ||
          existing.entryId !== input.entryId ||
          JSON.stringify(existing.members.map((m) => m.id)) !== JSON.stringify(ids)
        )
          throw new HttpError(409, "团队资料已变化，请刷新后再试")
      }
    }
    await client.query("COMMIT")
    return input.id
  } catch (error) {
    await client.query("ROLLBACK")
    throw error
  } finally {
    client.release()
  }
}

export async function teams(
  owner: string,
  id?: string,
  client: Pick<PoolClient, "query"> = pool
) {
  return (
    await client.query<Team>(
      `SELECT s.id,s.name,s.revision,s.entry_id AS "entryId",s.shared_note AS "sharedNote",
 ARRAY(SELECT jsonb_build_object('id',a.id,'name',a.name,'role',a.role,'model',a.model,'position',m.position)
 FROM squad_members m JOIN agents a ON a.id=m.agent_id WHERE m.squad_id=s.id ORDER BY m.position) members
 FROM squads s JOIN threads th ON th.squad_id=s.id AND th.id=s.id WHERE s.owner_id=$1 AND ($2::text IS NULL OR s.id=$2) ORDER BY th.active_at DESC,s.id`,
      [owner, id ?? null]
    )
  ).rows
}

export async function freezeTeam(
  owner: string,
  id: string,
  agent: string,
  turn: NonNullable<TaskInput["teamTurn"]>
): Promise<TeamSnapshot> {
  const [group] = await teams(owner, id)
  if (!group) throw new HttpError(404, "找不到团队")
  if (group.revision !== turn.revision)
    throw new HttpError(409, "团队资料已变化，请刷新后再试")
  const lead = group.members.find((m) => m.position === 0),
    assignee = group.members.find((m) => m.id === agent),
    reviewer = group.members.find((m) => m.id === turn.reviewerId)
  if (!lead || !assignee || (turn.reviewerId && (!reviewer || reviewer.id === agent)))
    throw new HttpError(422, "请选择组内成员，复核人需要与经办人不同")
  async function speaker(m: Member) {
    const { runtime, model } = await agentModel(m.model)
    if (runtime !== "agent")
      throw new HttpError(422, "请选择组内成员，复核人需要与经办人不同")
    return { id: m.id, name: m.name, role: m.role, model }
  }
  const item = group.entryId
    ? (
        await pool.query(
          "SELECT id,title,left(body,4000) AS excerpt FROM library_entries WHERE owner_id=$1 AND id=$2",
          [owner, group.entryId]
        )
      ).rows[0]
    : null
  return {
    id,
    name: group.name,
    revision: group.revision,
    mode: turn.mode,
    sharedNote: group.sharedNote,
    project: item
      ? {
          id: item.id,
          title: redactSecrets(item.title),
          excerpt: redactSecrets(item.excerpt),
        }
      : null,
    assignee: await speaker(assignee),
    lead: await speaker(lead),
    ...(reviewer ? { reviewer: await speaker(reviewer) } : {}),
  }
}

export function teamData(team: TeamSnapshot) {
  return JSON.stringify({
    team: team.name,
    sharedNote: team.sharedNote,
    project: team.project,
  })
}

export async function teamHistory(owner: string, id: string) {
  return (
    await pool.query<{
      id: string
      goal: string
      status: string
      error: string | null
      name: string
      revision: number
      reports: TeamReport[]
      summary: string | null
      created: Date
    }>(
      `SELECT t.id,t.goal,t.status,t.error,t.config_snapshot#>>'{team,assignee,name}' AS name,(t.config_snapshot#>>'{team,revision}')::int revision,
 COALESCE(t.result->'teamReports','[]'::jsonb) AS reports,t.result->>'summary' AS summary,t.created_at AS created
 FROM tasks t JOIN squads s ON s.id=t.thread_id AND s.owner_id=t.owner_id WHERE t.owner_id=$1 AND t.thread_id=$2 AND t.source='team' ORDER BY t.thread_turn`,
      [owner, id]
    )
  ).rows
}
