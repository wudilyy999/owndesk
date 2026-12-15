import { randomUUID } from "node:crypto"
import { eq } from "drizzle-orm"
import { pool, db } from "@/db"
import { healthSnapshots } from "@/db/schema"
import { env } from "./env"
import { HttpError } from "./errors"
import { encryptSecret, decryptSecret } from "./secrets"
import { healthDays } from "./health-data"
const context = (owner: string, revision: string) =>
  "health:" + env.INSTALL_ID + ":" + owner + ":" + revision
export async function readHealth(owner: string) {
  const [row] = await db
    .select()
    .from(healthSnapshots)
    .where(eq(healthSnapshots.ownerId, owner))
  if (!row) return null
  return {
    revision: row.revision,
    updated: row.updatedAt.toISOString(),
    days: healthDays.parse(
      JSON.parse(decryptSecret(row.cipher, context(owner, row.revision)))
    ),
  }
}
export async function replaceHealth(
  owner: string,
  previous: string,
  raw: unknown | null
) {
  const revision = randomUUID()
  const cipher =
    raw === null
      ? null
      : encryptSecret(JSON.stringify(healthDays.parse(raw)), context(owner, revision))
  const changed =
    cipher === null
      ? await pool.query(
          "DELETE FROM health_snapshots WHERE owner_id=$1 AND revision=$2",
          [owner, previous]
        )
      : previous
        ? await pool.query(
            "UPDATE health_snapshots SET revision=$3,cipher=$4,updated_at=now() WHERE owner_id=$1 AND revision=$2",
            [owner, previous, revision, cipher]
          )
        : await pool.query(
            "INSERT INTO health_snapshots(owner_id,revision,cipher) VALUES($1,$2,$3) ON CONFLICT DO NOTHING",
            [owner, revision, cipher]
          )
  if (!changed.rowCount) throw new HttpError(409, "健康记录已变化，请刷新后再试")
  return revision
}
