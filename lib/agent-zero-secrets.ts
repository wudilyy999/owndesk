import { pool } from "@/db"
import type { PoolClient } from "pg"
import { encryptSecret, decryptSecret } from "@/lib/secrets"
import { pluginNameSchema } from "@/lib/agent-zero"
import { z } from "zod"

export const pluginSecretsSchema = z.record(
  z.string().regex(/^[A-Z][A-Z0-9_]{0,99}$/),
  z.string().max(8000).nullable()
)
const key = (id: string, name: string) => `plugins.agentZero.secret.${id}.${name}`
export async function pluginSecretKeys(
  id: string,
  client: PoolClient | typeof pool = pool
) {
  pluginNameSchema.parse(id)
  return (
    await client.query(
      "SELECT key FROM settings WHERE starts_with(key,$1) AND key !~ $2 ORDER BY key",
      [`plugins.agentZero.secret.${id}.`, "[.]OPERATION_[A-F0-9]{32}_"]
    )
  ).rows.map((row) => row.key.split(".").at(-1) as string)
}
export async function savePluginSecrets(
  id: string,
  input: unknown,
  transaction?: PoolClient
) {
  pluginNameSchema.parse(id)
  const values = pluginSecretsSchema.parse(input)
  const client = transaction ?? (await pool.connect())
  try {
    if (!transaction) await client.query("BEGIN")
    for (const [name, value] of Object.entries(values)) {
      const setting = key(id, name)
      if (value === null || value === "")
        await client.query("DELETE FROM settings WHERE key=$1", [setting])
      else
        await client.query(
          "INSERT INTO settings(key,value,updated_at) VALUES($1,$2,now()) ON CONFLICT(key) DO UPDATE SET value=$2,updated_at=now()",
          [setting, encryptSecret(value, setting)]
        )
    }
    if (!transaction) await client.query("COMMIT")
    return await pluginSecretKeys(id, client)
  } catch (error) {
    if (!transaction) await client.query("ROLLBACK")
    throw error
  } finally {
    if (!transaction) client.release()
  }
}
export async function readPluginSecrets(id: string, names: string[]) {
  const result: Record<string, string> = {}
  for (const name of names) {
    const setting = key(id, name)
    const row = (await pool.query("SELECT value FROM settings WHERE key=$1", [setting]))
      .rows[0]
    if (row) result[name] = decryptSecret(row.value, setting)
  }
  return result
}

export function pluginConfigCredentials(
  config: Record<string, unknown>,
  prefix = "CONFIG"
) {
  const secrets: Record<string, string> = {}
  const visit = (value: unknown, path: string[]): unknown => {
    if (
      typeof value === "string" &&
      value &&
      !value.startsWith("§§secret(") &&
      /(?:api[_-]?key|token|secret|password)/i.test(path.at(-1) ?? "")
    ) {
      const name = (prefix + "_" + path.join("_").replace(/[^A-Za-z0-9_]/g, "_"))
        .toUpperCase()
        .slice(0, 100)
      if (secrets[name] !== undefined && secrets[name] !== value)
        throw new Error("Credential paths collide; use dedicated credential names")
      secrets[name] = value
      return `§§secret(${name})`
    }
    if (Array.isArray(value))
      return value.map((item, index) => visit(item, [...path, String(index)]))
    if (value && typeof value === "object")
      return Object.fromEntries(
        Object.entries(value).map(([key, item]) => [key, visit(item, [...path, key])])
      )
    return value
  }
  return { config: visit(config, []) as Record<string, unknown>, secrets }
}

export function maskPluginValues<T>(value: T, credentials: Record<string, string>): T {
  const filter = (item: unknown): unknown => {
    if (typeof item === "string") {
      for (const [name, secret] of Object.entries(credentials).sort(
        (a, b) => b[1].length - a[1].length
      ))
        if (secret) item = (item as string).replaceAll(secret, `§§secret(${name})`)
      return item
    }
    if (Array.isArray(item)) return item.map(filter)
    if (item && typeof item === "object")
      return Object.fromEntries(
        Object.entries(item).map(([key, item]) => [key, filter(item)])
      )
    return item
  }
  return filter(value) as T
}
