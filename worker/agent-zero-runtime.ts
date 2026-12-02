import { randomBytes } from "node:crypto"
import { pool } from "@/db"
import { env } from "@/lib/env"
import { docker, dockerRaw } from "@/lib/docker"
import { encryptSecret } from "@/lib/secrets"
import {
  containerController,
  containerHealth,
  workstationVolume,
} from "@/lib/workstation"
import { setTimeout as delay } from "node:timers/promises"
import type { AgentZeroPluginReference } from "@/lib/agent-zero"

const nameFor = (agentId: string, plugin: string) =>
  `pa-${env.INSTALL_ID.slice(0, 8)}-plugin-${agentId}-${plugin}`
const setting = (agentId: string, plugin: string) =>
  `plugins.agentZero.runtime.${agentId}.${plugin}`
const pending = new Map<string, Promise<string>>()
export function ensurePluginRuntime(
  agentId: string,
  reference: AgentZeroPluginReference
) {
  const key = setting(agentId, reference.id)
  let running = pending.get(key)
  if (!running) {
    running = prepare(agentId, reference.id).finally(() => pending.delete(key))
    pending.set(key, running)
  }
  return running
}
async function prepare(agentId: string, plugin: string) {
  const name = nameFor(agentId, plugin),
    key = setting(agentId, plugin)
  const current = await dockerRaw(["inspect", "--format", "{{.State.Running}}", name])
  if (current.exitCode !== 0) {
    if (!/No such (object|container)/i.test(current.stderr))
      throw new Error(current.stderr)
    const token = randomBytes(32).toString("hex")
    await pool.query(
      "INSERT INTO settings(key,value,updated_at) VALUES($1,$2,now()) ON CONFLICT(key) DO UPDATE SET value=$2,updated_at=now()",
      [key, encryptSecret(token, key)]
    )
    await docker(
      [
        "create",
        "--name",
        name,
        "--label",
        `personal-agent.install=${env.INSTALL_ID}`,
        "--label",
        `personal-agent.agent=${agentId}`,
        "--label",
        `personal-agent.plugin=${plugin}`,
        "--env",
        "PA_WORKSPACE_TOKEN",
        "--volume",
        `${workstationVolume(agentId)}:/home/agent`,
        "--memory",
        "1024m",
        "--cpus",
        "1",
        "--pids-limit",
        "256",
        "--shm-size",
        "256m",
        ...(env.WORKSTATION_NETWORK
          ? [
              "--network",
              env.WORKSTATION_NETWORK,
              "--dns",
              env.PA_GUEST_DNS,
              "--cap-drop",
              "CAP_NET_RAW",
              "--sysctl",
              "net.ipv6.conf.all.disable_ipv6=1",
              "--sysctl",
              "net.ipv6.conf.default.disable_ipv6=1",
            ]
          : []),
        "--entrypoint",
        "node",
        env.WORKSTATION_IMAGE,
        "/opt/owndesk-controller/server.mjs",
      ],
      { env: { PA_WORKSPACE_TOKEN: token } }
    )
  }
  if (current.exitCode !== 0 || current.stdout.toString().trim() !== "true")
    await docker(["start", name])
  const until = Date.now() + 30000
  while (Date.now() < until) {
    const health = await dockerRaw([
      "exec",
      name,
      "curl",
      "-fsS",
      "http://127.0.0.1:6079/health",
    ])
    if (health.exitCode === 0) return name
    await delay(100)
  }
  throw new Error(`Plugin runtime ${name} did not become ready`)
}
export async function pluginActionBackend(
  agentId: string,
  reference: AgentZeroPluginReference
) {
  let container = await ensurePluginRuntime(agentId, reference)
  return {
    containerName: container,
    prepare: async (epoch: number) => {
      let health = await containerHealth(container)
      if (health.epoch !== epoch || health.mode !== "agent") {
        if (health.active > 0 || health.epoch >= epoch) {
          await docker(["stop", "--time", "5", container])
          container = await ensurePluginRuntime(agentId, reference)
          health = await containerHealth(container)
        }
        await containerController(container, "/control", { epoch, mode: "agent" })
        // Parent epochs are monotonic; a fresh runtime starts at zero.
        health = await containerHealth(container)
      }
      return { bootId: health.bootId, epoch: health.epoch }
    },
    call: <T = Record<string, unknown>>(route: string, body: unknown) =>
      containerController<T>(container, route, body),
  }
}
export async function stopActivePluginActions(agentId: string) {
  const names = (
    await docker([
      "ps",
      "--filter",
      `label=personal-agent.install=${env.INSTALL_ID}`,
      "--filter",
      `label=personal-agent.agent=${agentId}`,
      "--filter",
      "label=personal-agent.plugin",
      "--format",
      "{{.Names}}",
    ])
  ).stdout
    .toString()
    .trim()
    .split("\n")
    .filter(Boolean)
  for (const name of names) {
    const health = await containerHealth(name)
    if (health.active > 0) await docker(["stop", "--time", "5", name])
  }
}

export async function stopIdlePluginRuntimes(agentId: string) {
  const services = (
    await pool.query("SELECT value FROM settings WHERE key LIKE $1", [
      `plugins.agentZero.service.${agentId}.%`,
    ])
  ).rows.map((row) => JSON.parse(row.value))
  const names = (
    await docker([
      "ps",
      "--filter",
      `label=personal-agent.install=${env.INSTALL_ID}`,
      "--filter",
      `label=personal-agent.agent=${agentId}`,
      "--filter",
      "label=personal-agent.plugin",
      "--format",
      '{{.Names}} {{.Label "personal-agent.plugin"}}',
    ])
  ).stdout
    .toString()
    .trim()
    .split("\n")
    .filter(Boolean)
  for (const row of names) {
    const [name, plugin] = row.split(" ")
    if (services.some((service) => service.reference.id === plugin && service.desired))
      continue
    if ((await containerHealth(name)).active === 0)
      await docker(["stop", "--time", "5", name])
  }
}
