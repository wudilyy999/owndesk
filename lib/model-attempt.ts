import { pool } from "@/db"
import type { PoolClient } from "pg"
import { callCost, toMicros, type Price } from "@/lib/providers/pricing"
export async function finishAttempt(
  id: string,
  price: Price | null,
  usage: { input: number; output: number; cached?: number } | null,
  error?: string,
  client?: PoolClient
) {
  const cost = usage ? callCost(price, usage) : null
  await (client ?? pool).query(
    `UPDATE task_model_attempts SET status=$2,usage=$3,cost_micros=COALESCE($4,cost_micros),error=$5,finished_at=now() WHERE id=$1::bigint`,
    [
      id,
      usage ? "succeeded" : "unknown",
      usage
        ? JSON.stringify({
            input: usage.input,
            output: usage.output,
            cached: usage.cached ?? 0,
            reasoning: 0,
            missing: false,
          })
        : null,
      cost === null ? null : toMicros(cost),
      error ? error.slice(0, 2000) : null,
    ]
  )
}
