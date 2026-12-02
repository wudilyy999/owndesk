import { randomUUID } from "node:crypto"
import { pool } from "@/db"
import type { Task } from "@/db/schema"
import type { AgentZeroPluginReference, PluginOperation } from "@/lib/agent-zero"
import { installedAgentZeroPlugins, loadAgentZeroPackage } from "@/lib/agent-zero-plugins"
import { docker } from "@/lib/docker"
import { readPluginSecrets } from "@/lib/agent-zero-secrets"
import { runPluginOperation } from "@/lib/agent-zero-operations"

type Service = {
  agentId: string
  ownerId: string
  reference: AgentZeroPluginReference
  operation: PluginOperation
  contextId: string
  id: string
  runId: string
  desired: boolean
  lastError?: string
}
const key = (service: Pick<Service, "agentId" | "reference" | "id">) =>
  `plugins.agentZero.service.${service.agentId}.${service.reference.id}.${service.id}`
async function save(service: Service) {
  await pool.query(
    "INSERT INTO settings(key,value,updated_at) VALUES($1,$2,now()) ON CONFLICT(key) DO UPDATE SET value=$2,updated_at=now()",
    [key(service), JSON.stringify(service)]
  )
}
export async function rememberPluginService(
  task: Task,
  operation: PluginOperation,
  raw: unknown
) {
  const result = raw as { id: string; runId: string }
  if (operation.method === "status") return
  const reference = task.configSnapshot.agentZeroPlugins!.find(
    (item) => item.id === operation.plugin
  )!
  await save({
    agentId: task.agentId,
    ownerId: task.ownerId,
    reference,
    operation,
    contextId: task.id,
    id: result.id,
    runId: result.runId ?? "",
    desired: operation.method === "start",
  })
}
async function control(
  container: string,
  service: Service,
  method: "start" | "stop" | "status"
) {
  if (method === "status") {
    const root = `/home/agent/.local/share/personal-agent/agent-zero/${service.reference.id}/${service.reference.commit}`
    const result = await docker(
      [
        "exec",
        "-i",
        container,
        "python3",
        "-c",
        `import sys,json,importlib.util,pathlib;p=json.load(sys.stdin);r=pathlib.Path(p["root"]);s=importlib.util.spec_from_file_location("services",r/".pa-runtime/helpers/services.py");m=importlib.util.module_from_spec(s);s.loader.exec_module(m);print(json.dumps(m.status(r,p["id"])))`,
      ],
      { input: JSON.stringify({ root, id: service.id }), timeoutMs: 10000 }
    )
    return JSON.parse(result.stdout.toString()) as {
      id: string
      runId: string
      alive: boolean
      phase: string
    }
  }
  const { agentZeroOperationShellInput, prepareAgentZeroPackage } =
    await import("./agent-zero")
  const pkg = await loadAgentZeroPackage(service.reference.id, service.reference.commit)
  await prepareAgentZeroPackage(container, pkg, 3, method === "start")
  const action = `control-${randomUUID()}`
  const input = agentZeroOperationShellInput(
    service.reference,
    { ...service.operation, method, contextId: service.contextId },
    {
      id: service.contextId,
      configSnapshot: {
        runtime: "agent",
        model: "service",
        instructions: "",
        memories: [],
      },
    }
  )
  await docker(
    ["exec", "-e", `PA_ACTION_ID=${action}`, container, "bash", "-c", input.command],
    { timeoutMs: 180000 }
  )
  const root = `/home/agent/.local/share/personal-agent/agent-zero/${service.reference.id}/${service.reference.commit}`
  const result = JSON.parse(
    (
      await docker(["exec", container, "cat", `${root}/.pa-results/${action}.json`])
    ).stdout.toString()
  )
  if (result.ok === false) throw new Error(result.message)
  return result.additional.service as {
    id: string
    runId: string
    alive: boolean
    phase: string
  }
}
export async function restoreAgentZeroServices(
  agentId: string,
  container: string,
  plugin: string
) {
  const row = (
    await pool.query(
      "SELECT mode,desired_mode,active_task_id FROM workstation_control WHERE agent_id=$1",
      [agentId]
    )
  ).rows[0]
  if (row.mode === "human" || row.desired_mode || row.active_task_id) return
  const records = (
    await pool.query("SELECT value FROM settings WHERE starts_with(key,$1)", [
      `plugins.agentZero.service.${agentId}.${plugin}.`,
    ])
  ).rows
  if (!records.length) return
  const installed = await installedAgentZeroPlugins()
  for (const value of records) {
    const service = JSON.parse(value.value) as Service
    if (!service.desired) continue
    const active = installed.find(
      (item) =>
        item.id === service.reference.id &&
        item.enabled &&
        item.commit === service.reference.commit
    )
    if (!active) {
      await control(container, service, "stop")
      service.desired = false
      service.lastError =
        "Plugin was disabled or upgraded; start its new service explicitly"
      await save(service)
      continue
    }
    const current = await control(container, service, "status")
    if (current.phase === "failed") {
      service.desired = false
      service.lastError = "Original service failed; inspect its log before restarting"
      await save(service)
      continue
    }
    const status = await control(container, service, "start")
    if (status.runId !== service.runId) {
      service.runId = status.runId
      delete service.lastError
      await save(service)
    }
  }
}
const mailbox = `import json,pathlib,re,sys
p=json.load(sys.stdin);folder=pathlib.Path(p["root"])/".pa-host"/p["runId"]
if p["operation"]=="read":
 print(json.dumps([json.loads(f.read_text()) for f in sorted(folder.glob("*.request.json"),key=lambda f:int(f.name.split(".")[0])) if not f.with_name(f.name.replace("request","response")).exists() and not f.with_name(f.name.replace("request","consumed")).exists()]))
else:
 folder.mkdir(parents=True,exist_ok=True);file=folder/(str(p["number"])+".response.json");tmp=file.with_suffix(".partial");tmp.write_text(json.dumps(p["response"],ensure_ascii=False));tmp.replace(file)
`
export async function pluginServiceTick(signal: AbortSignal) {
  const { workspaceRow } = await import("@/lib/workstation")
  for (const row of (
    await pool.query(
      "SELECT value FROM settings WHERE key LIKE 'plugins.agentZero.service.%' AND (value::jsonb->>'desired')::boolean=true"
    )
  ).rows) {
    signal.throwIfAborted()
    let service = JSON.parse(row.value) as Service
    try {
      const workspace = await workspaceRow(service.agentId)
      const container = await (
        await import("./agent-zero-runtime")
      ).ensurePluginRuntime(service.agentId, service.reference)
      await restoreAgentZeroServices(service.agentId, container, service.reference.id)
      if (workspace.mode === "human" || workspace.desiredMode) continue
      service = JSON.parse(
        (await pool.query("SELECT value FROM settings WHERE key=$1", [key(service)]))
          .rows[0].value
      )
      if (!service.desired) continue
      const root = `/home/agent/.local/share/personal-agent/agent-zero/${service.reference.id}/${service.reference.commit}`
      const pending = JSON.parse(
        (
          await docker(["exec", "-i", container, "python3", "-c", mailbox], {
            input: JSON.stringify({ operation: "read", root, runId: service.runId }),
            maxOutputBytes: 2000000,
          })
        ).stdout.toString()
      )
      for (const request of pending) {
        signal.throwIfAborted()
        const requestId =
          (
            await pool.query("SELECT value FROM settings WHERE key=$1", [
              `plugins.agentZero.serviceRequest.${service.runId}.${request.number}`,
            ])
          ).rows[0]?.value ?? randomUUID()
        await pool.query(
          "INSERT INTO settings(key,value,updated_at) VALUES($1,$2,now()) ON CONFLICT(key) DO NOTHING",
          [
            `plugins.agentZero.serviceRequest.${service.runId}.${request.number}`,
            requestId,
          ]
        )
        const result = await runPluginOperation(
          service.ownerId,
          {
            agentId: service.agentId,
            requestId,
            operation: {
              plugin: service.reference.id,
              kind: "host",
              entry: ".pa-host-request",
              input: request,
            },
          },
          signal
        )
        let response = result.additional.host
        if (request.method === "secrets.load" && response.ok)
          response = {
            ok: true,
            value: await readPluginSecrets(
              service.reference.id,
              service.reference.secretKeys ?? []
            ),
          }
        await docker(["exec", "-i", container, "python3", "-c", mailbox], {
          input: JSON.stringify({
            operation: "write",
            root,
            runId: service.runId,
            number: request.number,
            response,
          }),
          timeoutMs: 30000,
        })
      }
    } catch (error) {
      if (signal.aborted) throw error
      const { redactSecrets } = await import("@/lib/redact-secrets")
      service.desired = false
      service.lastError = redactSecrets(String(error))
      await save(service)
      console.error(
        `Plugin ${service.reference.id} background service stopped`,
        service.lastError
      )
      const container = await (
        await import("./agent-zero-runtime")
      ).ensurePluginRuntime(service.agentId, service.reference)
      await docker(["stop", "--time", "5", container])
    }
  }
}
