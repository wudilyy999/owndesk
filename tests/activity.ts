import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { pool } from "@/db"
import { activityFor, deliverBrief, saveBrief, briefSchedule } from "@/lib/activity"
import { saveEntry, changeEntry } from "@/lib/library"

assert.equal(new URL(process.env.DATABASE_URL!).pathname, "/library_probe")
const {
  rows: [owner],
} = await pool.query("SELECT user_id,time_zone FROM owners")
const id = owner.user_id
const old = await briefSchedule(id)
const key = randomUUID()
const time = new Date("2036-06-20T00:00:00Z")
const days = ["2036-06-20", "2036-06-21"].map((d) => "activity-brief:" + id + ":" + d)
const entry = await saveEntry(id, {
  title: key,
  body: "supplier",
  kind: "followup",
  dueDate: "2036-06-20",
})
try {
  await pool.query("UPDATE owners SET time_zone='Asia/Shanghai'")
  await saveBrief(id, { time: "08:00", locale: "en" })
  const summary = await activityFor(id, time, "decide")
  assert(
    summary.decide.some(
      (row) => row.title === key && row.href === "/library?entry=" + entry.id
    )
  )
  assert(!(await activityFor("other", time)).decide.length)
  assert.equal(await deliverBrief(new Date(+time - 60_000)), false)
  const results = await Promise.all([deliverBrief(time), deliverBrief(time)])
  assert.equal(results.filter(Boolean).length, 1)
  const result = await pool.query(
    "SELECT content,metadata FROM companion_messages WHERE id=$1",
    [days[0]]
  )
  assert.match(result.rows[0].content, /Daily brief/)
  assert.equal(result.rows[0].metadata.activityBrief, true)
  await saveBrief(id, { time: "07:45", locale: "zh-CN" })
  assert.equal(await deliverBrief(time), false)
  await changeEntry(id, entry.id, "complete")
  assert(!(await activityFor(id, time, "decide")).decide.some((row) => row.title === key))
  assert.equal(await deliverBrief(new Date(+time + 86400000)), true)
  await saveBrief(id, null)
  assert.equal(await deliverBrief(new Date(+time + 2 * 86400000)), false)
  console.log(
    "PASS: owner isolation, due date, completion, local time, concurrent delivery, reschedule, next day, disabling"
  )
} finally {
  await pool.query("DELETE FROM companion_messages WHERE id=ANY($1::text[])", [days])
  await changeEntry(id, entry.id, "delete")
  await saveBrief(id, old)
  await pool.query("UPDATE owners SET time_zone=$1", [owner.time_zone])
  await pool.end()
}
