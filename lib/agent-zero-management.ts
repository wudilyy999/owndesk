import { randomUUID } from "node:crypto"
import { isDeepStrictEqual } from "node:util"
import { pool } from "@/db"
import { z } from "zod"
import {
  installedAgentZeroPlugins,
  removeAgentZeroInstallation,
  downloadAgentZeroPlugin,
} from "@/lib/agent-zero-plugins"
import { runPluginOperation } from "@/lib/agent-zero-operations"
import { HttpError } from "@/lib/errors"
import { pluginNameSchema } from "@/lib/agent-zero"

export const pluginInstallRequestSchema = z.object({
  agentId: z.string().min(1).max(100),
  repository: z.string().max(300),
  ref: z.string().min(1).max(200).default("HEAD"),
  expectedName: pluginNameSchema.optional(),
  requestId: z.uuid().default(() => randomUUID()),
})

export async function installManagedAgentZeroPlugin(ownerId: string, raw: unknown) {
  const input = pluginInstallRequestSchema.parse(raw)
  const { requestId, ...installRequest } = input
  const priorRequest = (
    await pool.query(
      "SELECT request_payload FROM tasks WHERE owner_id=$1 AND source='plugin_service' AND request_key=$2",
      [ownerId, requestId]
    )
  ).rows[0]?.request_payload
  if (priorRequest) {
    if (
      !isDeepStrictEqual(
        priorRequest.pluginOperation?.input?.installRequest,
        installRequest
      )
    )
      throw new HttpError(
        409,
        "Installation request ID was reused with different parameters"
      )
    await runPluginOperation(ownerId, {
      agentId: input.agentId,
      requestId,
      operation: priorRequest.pluginOperation,
    })
    return installedAgentZeroPlugins()
  }
  const pkg = await downloadAgentZeroPlugin(
    input.repository,
    input.ref,
    input.expectedName
  )
  const prior = (await installedAgentZeroPlugins()).find((item) => item.id === pkg.id)
  const services = (
    await pool.query(
      "SELECT value FROM settings WHERE key LIKE $1 AND value::jsonb->'reference'->>'id'=$2 AND (value::jsonb->>'desired')::boolean=true",
      [`plugins.agentZero.service.${input.agentId}.%`, pkg.id]
    )
  ).rows.map((row) => {
    const value = JSON.parse(row.value)
    return { id: value.id, operation: value.operation, commit: value.reference.commit }
  })
  await runPluginOperation(ownerId, {
    agentId: input.agentId,
    requestId: input.requestId,
    operation: {
      plugin: pkg.id,
      kind: "install",
      entry: ".pa-install",
      commit: pkg.commit,
      priorCommit: prior?.commit,
      input: { services, installRequest },
    },
  })
  return installedAgentZeroPlugins()
}

export async function uninstallAgentZeroPlugin(ownerId: string, raw: unknown) {
  const input = z
    .object({
      id: z.string().min(1),
      agentId: z.string().min(1),
      requestId: z
        .string()
        .uuid()
        .default(() => randomUUID()),
    })
    .parse(raw)
  const item = (await installedAgentZeroPlugins()).find(
    (plugin) => plugin.id === input.id
  )
  if (!item) return installedAgentZeroPlugins()
  const active = (
    await pool.query(
      "SELECT id FROM tasks WHERE status NOT IN ('completed','failed','cancelled') AND config_snapshot->'agentZeroPlugins' @> $1::jsonb",
      [JSON.stringify([{ id: input.id }])]
    )
  ).rows
  if (active.length)
    throw new HttpError(
      409,
      `Plugin is used by active tasks: ${active.map((task) => task.id).join(", ")}`
    )
  const services = (
    await pool.query(
      "SELECT value FROM settings WHERE key LIKE 'plugins.agentZero.service.%' AND value::jsonb->'reference'->>'id'=$1",
      [input.id]
    )
  ).rows.map((row) => JSON.parse(row.value))
  for (const service of services)
    if (service.desired)
      await runPluginOperation(ownerId, {
        agentId: service.agentId,
        requestId: randomUUID(),
        operation: {
          ...service.operation,
          commit: service.reference.commit,
          method: "stop",
          input: { ...service.operation.input, serviceId: service.id },
        },
      })
  if (item.hookMethods?.includes("uninstall"))
    await runPluginOperation(ownerId, {
      agentId: input.agentId,
      requestId: input.requestId,
      operation: {
        plugin: input.id,
        commit: item.commit,
        kind: "hook",
        entry: "hooks.py",
        method: "uninstall",
        input: {},
      },
    })
  const { docker } = await import("@/lib/docker")
  const { env } = await import("@/lib/env")
  const names = (
    await docker([
      "ps",
      "-a",
      "--filter",
      `label=personal-agent.install=${env.INSTALL_ID}`,
      "--filter",
      `label=personal-agent.plugin=${input.id}`,
      "--format",
      "{{.Names}}",
    ])
  ).stdout
    .toString()
    .trim()
    .split("\n")
    .filter(Boolean)
  if (names.length) await docker(["rm", "-f", ...names])
  return removeAgentZeroInstallation(input.id)
}
