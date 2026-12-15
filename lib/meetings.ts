import { createHash } from "node:crypto"
import { z } from "zod"
import { and, eq, asc } from "drizzle-orm"
import { db, pool } from "@/db"
import { libraryEntries, meetingActions } from "@/db/schema"
import { HttpError } from "@/lib/errors"
import { projectEvents } from "./project-tracking"
import { meetingCalendar } from "./connections"

type Action = typeof meetingActions.$inferSelect
const oneLine = (len: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(len)
    .regex(/^[^\r\n]+$/)
const input = z.object({
  meetingId: oneLine(100),
  title: oneLine(180),
  assignee: oneLine(100),
  due: z.iso.date(),
  evidence: z.string().trim().min(1).max(2000),
})
export async function briefing(owner: string, id: string) {
  const [meeting] = await db
    .select()
    .from(libraryEntries)
    .where(and(eq(libraryEntries.id, id), eq(libraryEntries.ownerId, owner)))
  if (!meeting) throw new HttpError(404, "找不到会议资料")
  const [events, actions] = await Promise.all([
    projectEvents(owner, id),
    db
      .select({ action: meetingActions, done: libraryEntries.done })
      .from(meetingActions)
      .leftJoin(libraryEntries, eq(libraryEntries.id, meetingActions.followupId))
      .where(and(eq(meetingActions.ownerId, owner), eq(meetingActions.meetingId, id)))
      .orderBy(asc(meetingActions.due)),
  ])
  const materials = [
    {
      origin: "/library?entry=" + encodeURIComponent(id),
      title: meeting.title,
      body: meeting.body,
    },
    ...events.filter((e) => !e.origin.startsWith("/library?entry=meeting-")),
  ]
  const points = materials.flatMap((item) =>
    item.body
      .split(/\r?\n/)
      .map((v) => v.trim())
      .filter(
        (line) =>
          line &&
          /(?:待定|待办|议题|确认|行动项|截止|负责人|决定|跟进|[?？]|\b(?:todo|agenda|decisions?|follow[- ]?up|action items?|deadline)\b)/iu.test(
            line
          )
      )
      .map((line) => ({ origin: item.origin, title: item.title, line }))
  )
  return { meeting, materials, points, actions }
}

// One meeting, responsibility, action and due date identify the same commitment,
// even on another device. Retain the original citation if the wording changes.
export async function addAction(owner: string, raw: unknown) {
  const data = input.parse(raw)
  const id = createHash("sha512")
    .update(
      JSON.stringify([
        owner,
        data.meetingId,
        ...[data.title, data.assignee].map((v) =>
          v.normalize("NFKC").toLowerCase().replace(/\s+/g, " ")
        ),
        data.due,
      ])
    )
    .digest("hex")
    .slice(0, 40)
  const followup = "meeting-" + id
  const client = await pool.connect()
  try {
    await client.query("BEGIN")
    const {
      rows: [meeting],
    } = await client.query(
      "SELECT title FROM library_entries WHERE id=$1 AND owner_id=$2 FOR UPDATE",
      [data.meetingId, owner]
    )
    if (!meeting) throw new HttpError(404, "找不到会议资料")
    const {
      rows: [existing],
    } = await client.query("SELECT followup_id FROM meeting_actions WHERE id=$1", [id])
    if (existing) {
      if (!existing.followup_id)
        throw new HttpError(409, "该行动项的跟进已删除，请核对后重新命名")
      await client.query("COMMIT")
      return id
    }
    await client.query(
      "INSERT INTO library_entries(id,owner_id,kind,title,body,due_date) VALUES($1,$2,'followup',$3,$4,$5)",
      [
        followup,
        owner,
        data.title,
        data.assignee + " · " + meeting.title + "\n" + data.evidence,
        data.due,
      ]
    )
    await client.query(
      "INSERT INTO meeting_actions(id,owner_id,meeting_id,followup_id,assignee,title,due,evidence) VALUES($1,$2,$3,$4,$5,$6,$7,$8)",
      [
        id,
        owner,
        data.meetingId,
        followup,
        data.assignee,
        data.title,
        data.due,
        data.evidence,
      ]
    )
    await client.query(
      `INSERT INTO library_project_events(entry_id,origin,title,body,at) VALUES($1,$2,$3,$4,now()),($5,$6,$7,$8,now())`,
      [
        data.meetingId,
        "/library?entry=" + followup,
        data.title,
        data.assignee + " · " + data.due + "\n" + data.evidence,
        followup,
        "/meetings?id=" + encodeURIComponent(data.meetingId),
        meeting.title,
        data.evidence,
      ]
    )
    await client.query("COMMIT")
    return id
  } catch (e) {
    await client.query("ROLLBACK")
    throw e
  } finally {
    client.release()
  }
}
async function actionFor(owner: string, id: string) {
  const [item] = await db
    .select()
    .from(meetingActions)
    .where(and(eq(meetingActions.ownerId, owner), eq(meetingActions.id, id)))
  if (!item?.followupId) throw new HttpError(404, "找不到会议行动项")
  return item
}
function eventFor(item: Action) {
  const end = new Date(item.due + "T00:00:00Z")
  end.setUTCDate(end.getUTCDate() + 1)
  return {
    id: item.id,
    summary: item.title,
    description: item.assignee + "\n" + item.evidence,
    start: { date: item.due },
    end: { date: end.toISOString().slice(0, 10) },
  }
}
export async function syncMeetingCalendar(
  owner: string,
  id: string,
  connection: string,
  revision: number
) {
  const item = await actionFor(owner, id)
  if (item.calendarStatus === "saved") return "saved"
  if (item.calendarStatus === "pending" && item.connectionId !== connection)
    throw new HttpError(409, "请用原来的日历连接核对结果")
  const calendar = await meetingCalendar(owner, connection, revision)
  const claim = await pool.query(
    "UPDATE meeting_actions SET calendar_status='pending',connection_id=$3 WHERE id=$1 AND owner_id=$2 AND calendar_status IN ('ready','rejected') AND followup_id IS NOT NULL",
    [id, owner, connection]
  )
  if (!claim.rowCount) {
    const fresh = await actionFor(owner, id)
    if (fresh.calendarStatus === "saved") return "saved"
    if (fresh.connectionId !== connection || fresh.calendarStatus !== "pending")
      throw new HttpError(409, "请刷新后核对日历状态")
  }
  // A timed out insert can have succeeded remotely. Any later click reads this
  // exact event ID instead of automatically posting again.
  const result = await calendar(eventFor(item), !!claim.rowCount)
  if (result !== "pending")
    await pool.query(
      "UPDATE meeting_actions SET calendar_status=$3 WHERE owner_id=$1 AND id=$2 AND connection_id=$4 AND calendar_status='pending'",
      [owner, id, result, connection]
    )
  return result
}

const escape = (s: string) =>
  s
    .replaceAll("\\", "\\\\")
    .replace(/\r\n?|\n/g, "\\n")
    .replace(/([,;])/g, "\\$1")
function fold(text: string) {
  let value = "",
    n = 0
  for (const ch of text) {
    const size = Buffer.byteLength(ch)
    if (n + size > 75) {
      value += "\r\n "
      n = 1
    }
    value += ch
    n += size
  }
  return value
}
export async function calendarFile(owner: string, id: string) {
  const item = await actionFor(owner, id),
    event = eventFor(item)
  const stamp = item.createdAt
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d+Z$/, "Z")
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//OwnDesk//Meeting follow-up//EN",
    "BEGIN:VEVENT",
    "UID:" + event.id + "@owndesk",
    "DTSTAMP:" + stamp,
    "DTSTART;VALUE=DATE:" + event.start.date.replaceAll("-", ""),
    "DTEND;VALUE=DATE:" + event.end.date.replaceAll("-", ""),
    "SUMMARY:" + escape(event.summary),
    "DESCRIPTION:" + escape(event.description),
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ]
    .map(fold)
    .join("\r\n")
}
