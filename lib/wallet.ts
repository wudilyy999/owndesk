import { z } from "zod"
import { pool } from "@/db"
import { HttpError } from "./errors"
export const reviewLabels = {
  paid: "已核对扣款",
  not_charged: "未扣款",
  refunded: "全额已退",
  open: "待核对",
}
type Review = {
  revision: number
  outcome: keyof typeof reviewLabels
  currency: string | null
  amount: string | null
  at: string
}
export async function wallet(owner: string) {
  const { rows } = await pool.query<{
    id: string
    task: string
    merchant: string
    amount: string
    method: string | null
    origin: string
    created: Date
    decision: string | null
    status: string
    dispatch: string | null
    page: string | null
    receipt: string | null
    history: Review[]
  }>(
    `
 SELECT r.id,t.id AS task,r.payload->>'merchant' merchant,r.payload->>'amount' amount,r.payload#>>'{method,hint}' AS method,
 r.payload->>'origin' origin,r.created_at AS created,r.decision,r.status,d.status AS dispatch,
 p.receipt#>>'{output,evidence,status,text}' AS page,p.receipt#>>'{output,evidence,receipt,text}' AS receipt,
 ARRAY(SELECT jsonb_build_object('revision',w.revision,'outcome',w.outcome,'currency',w.currency,'amount',w.amount::text,'at',w.created_at) FROM wallet_reviews w WHERE submission_id=r.id ORDER BY revision DESC) history
 FROM task_requests r JOIN tasks t ON t.id=r.task_id
 LEFT JOIN LATERAL (SELECT status FROM task_actions WHERE task_id=t.id AND kind='payment_submit' AND input->>'submissionRequestId'=r.id ORDER BY created_at DESC LIMIT 1) d ON true
 LEFT JOIN LATERAL (SELECT receipt FROM task_actions WHERE task_id=t.id AND kind='payment_result' AND status='succeeded' AND receipt#>>'{output,submissionRequestId}'=r.id AND receipt#>>'{output,verification}'='page_text_only' ORDER BY created_at DESC LIMIT 1) p ON true
 WHERE t.owner_id=$1 AND r.payload->>'purpose'='payment_submit' ORDER BY r.created_at DESC,r.id`,
    [owner]
  )
  const totals = new Map<string, bigint>()
  for (const {
    history: [latest],
  } of rows)
    if (latest?.outcome === "paid")
      totals.set(
        latest.currency!,
        (totals.get(latest.currency!) ?? 0n) + BigInt(latest.amount!.replace(".", ""))
      )
  return {
    rows,
    totals: Array.from(totals, ([currency, n]) => ({
      currency,
      amount:
        n / 10000n + "." + (n % 10000n).toString().padStart(4, "0").replace(/00$/, ""),
    })),
  }
}
const fields = z.object({
  submission: z.string().min(1).max(200),
  revision: z.coerce.number().int().nonnegative(),
  outcome: z.enum(["paid", "not_charged", "refunded", "open"]),
})
const amount = z.object({
  currency: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{3}$/),
  amount: z
    .string()
    .trim()
    .regex(/^\d{1,16}(?:\.\d{1,4})?$/)
    .refine((n) => /[1-9]/.test(n)),
})
export async function reviewWallet(owner: string, raw: unknown) {
  const entry = fields.parse(raw)
  const value = entry.outcome === "paid" ? amount.parse(raw) : null
  const stored = await pool.query(
    `INSERT INTO wallet_reviews(submission_id,revision,outcome,currency,amount)
 SELECT r.id,$3::int+1,$4,$5,$6 FROM task_requests r JOIN tasks t ON t.id=r.task_id WHERE r.id=$1 AND t.owner_id=$2 AND r.payload->>'purpose'='payment_submit'
 AND EXISTS(SELECT 1 FROM task_actions a WHERE a.task_id=t.id AND a.kind='payment_submit' AND a.input->>'submissionRequestId'=r.id AND a.status IN ('unknown','succeeded','failed'))
 AND coalesce((SELECT max(revision) FROM wallet_reviews WHERE submission_id=r.id),0)=$3
 ON CONFLICT DO NOTHING RETURNING revision`,
    [
      entry.submission,
      owner,
      entry.revision,
      entry.outcome,
      value?.currency ?? null,
      value?.amount ?? null,
    ]
  )
  if (!stored.rowCount) throw new HttpError(409, "付款记录已变化，请刷新后核对")
  return stored.rows[0].revision as number
}
