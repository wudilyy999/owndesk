import { createHash } from "node:crypto"
import {
  readPluginSecrets,
  pluginConfigCredentials,
  savePluginSecrets,
  maskPluginValues,
  pluginSecretKeys,
} from "@/lib/agent-zero-secrets"
import { setTimeout as delay } from "node:timers/promises"
import { z } from "zod"
import { pool } from "@/db"
import type { Task } from "@/db/schema"
import type { AgentZeroPluginReference } from "@/lib/agent-zero"
import { docker } from "@/lib/docker"
import { appendEventInTransaction } from "@/lib/task-events"
import { redactSecrets } from "@/lib/redact-secrets"

const requestSchema = z.object({
  number: z.number().int().positive().max(2147483647),
  method: z.string().regex(/^[a-z][a-z0-9_.]{0,80}$/),
  params: z.record(z.string(), z.unknown()),
})
export type PluginHostRequest = z.infer<typeof requestSchema>
export type PluginHostResponse =
  { ok: true; value: unknown } | { ok: false; error: string }

// The fixed transport only reads requests / writes responses inside this action's directory.
const exchange = `import json,pathlib,re,sys
p=json.load(sys.stdin)
r=pathlib.Path(p["root"]).resolve()
f=r/".pa-host"/p["action"]
if not f.resolve().is_relative_to(r): raise ValueError("Invalid host request directory")
if p["op"]=="read":
 out=[]
 for name in f.glob("*.request.json"):
  match=re.fullmatch(r"([1-9][0-9]*)[.]request[.]json",name.name)
  if not match: continue
  if (f/(match[1]+".response.json")).exists() or (f/(match[1]+".consumed.json")).exists(): continue
  if name.stat().st_size>2000000: raise ValueError("Plugin host request exceeds 2 MB")
  value=json.loads(name.read_text(encoding="utf-8"))
  if str(value["number"])!=match[1]: raise ValueError("Request number mismatch")
  out.append(value)
 print(json.dumps(sorted(out,key=lambda v:v["number"]),ensure_ascii=False))
else:
 f.mkdir(parents=True,exist_ok=True)
 target=f/(str(p["number"])+".response.json")
 temporary=target.with_suffix(".partial")
 temporary.write_text(json.dumps(p["response"],ensure_ascii=False),encoding="utf-8")
 temporary.replace(target)
`

async function journalRequest(
  task: Task,
  segment: number,
  action: number,
  reference: AgentZeroPluginReference,
  request: PluginHostRequest,
  mask: (value: unknown) => unknown
) {
  const key = `plugin-host:${segment}:${action}:${request.number}`
  const client = await pool.connect()
  try {
    await client.query("BEGIN")
    await client.query("SELECT id FROM tasks WHERE id=$1 FOR UPDATE", [task.id])
    const previous = (
      await client.query<{ seq: number; payload: Record<string, unknown> }>(
        "SELECT seq,payload FROM task_events WHERE task_id=$1 AND key=$2",
        [task.id, key]
      )
    ).rows[0]
    const rawInput = { plugin: reference.id, commit: reference.commit, ...request }
    const input = {
      ...(mask(rawInput) as Record<string, unknown>),
      inputDigest: createHash("blake2b512")
        .update(
          JSON.stringify(rawInput, (_key, value) =>
            value && typeof value === "object" && !Array.isArray(value)
              ? Object.fromEntries(
                  Object.keys(value)
                    .sort()
                    .map((key) => [key, value[key]])
                )
              : value
          )
        )
        .digest("hex"),
    }
    if (previous && previous.payload.inputDigest !== input.inputDigest)
      throw new Error("Plugin request identity reused with different parameters")
    const sequence =
      previous?.seq ??
      (await appendEventInTransaction(
        client,
        task.id,
        key,
        "plugin_host_requested",
        input
      ))
    const saved = (
      await client.query<{ payload: PluginHostResponse }>(
        "SELECT payload FROM task_events WHERE task_id=$1 AND key=$2",
        [task.id, key + ":result"]
      )
    ).rows[0]?.payload
    await client.query("COMMIT")
    return { key, sequence, saved }
  } catch (error) {
    await client.query("ROLLBACK")
    throw error
  } finally {
    client.release()
  }
}

async function waitForModelGate(task: Task, requestId: string, signal: AbortSignal) {
  for (;;) {
    signal.throwIfAborted()
    const request = (
      await pool.query(
        "SELECT status,decision FROM task_requests WHERE task_id=$1 AND id=$2",
        [task.id, requestId]
      )
    ).rows[0]
    if (request.status !== "pending") {
      if (request.decision !== "continue")
        throw new Error("Plugin model request was declined")
      if (request.status !== "resolved") {
        const { resolveRequest } = await import("./runtime")
        await resolveRequest(task.id, requestId, {
          requestId,
          decision: request.decision,
        })
      }
      return
    }
    const cancelled = (
      await pool.query("SELECT cancel_requested_at FROM tasks WHERE id=$1", [task.id])
    ).rows[0].cancel_requested_at
    if (cancelled) throw new Error("Task was cancelled")
    await delay(200, undefined, { signal })
  }
}

async function executeHostRequest(
  task: Task,
  segment: number,
  action: number,
  reference: AgentZeroPluginReference,
  request: PluginHostRequest,
  sequence: number,
  signal: AbortSignal
): Promise<unknown> {
  if (request.method === "model.call") {
    const input = z
      .object({
        system: z.string().default(""),
        message: z.string().default(""),
        messages: z
          .array(
            z.object({
              role: z.enum(["system", "user", "assistant"]),
              content: z.string(),
            })
          )
          .optional(),
      })
      .parse(request.params)
    const history = input.messages ?? [
      ...(input.system ? [{ role: "system" as const, content: input.system }] : []),
      { role: "user" as const, content: input.message },
    ]
    const { pluginModelDecision } = await import("./model")
    for (;;) {
      signal.throwIfAborted()
      const result = await pluginModelDecision(
        task.id,
        segment,
        sequence,
        history,
        { id: reference.id, actionNo: action, requestNo: request.number },
        signal
      )
      if (result.kind === "capacity") {
        await delay(200, undefined, { signal })
        continue
      }
      if (result.kind === "request") {
        await waitForModelGate(task, result.requestId, signal)
        continue
      }
      return {
        text: result.text,
        usage: result.usage,
        costMicros: result.costMicros,
        finishReason: result.finishReason,
        reasoning: "",
      }
    }
  }
  if (request.method === "plugin.config.save") {
    const { pluginConfigSchema } = await import("@/lib/agent-zero")
    const { installedAgentZeroPlugins, configureAgentZeroPlugin } =
      await import("@/lib/agent-zero-plugins")
    const current = (await installedAgentZeroPlugins()).find(
      (item) => item.id === reference.id
    )
    if (!current || current.commit !== reference.commit)
      throw new Error("Plugin version changed; reopen its configuration panel")
    const parsed = pluginConfigCredentials(
      pluginConfigSchema.parse(request.params.values)
    )
    await configureAgentZeroPlugin(
      reference.id,
      current.enabled,
      request.params.values as Record<string, unknown>
    )
    return parsed.config
  }
  if (request.method === "settings.get") {
    const row = (
      await pool.query("SELECT value FROM settings WHERE key=$1", [
        `plugins.agentZero.settings.${reference.id}`,
      ])
    ).rows[0]
    const timeZone = (
      await pool.query("SELECT time_zone FROM owners WHERE user_id=$1", [task.ownerId])
    ).rows[0].time_zone
    return {
      timezone: timeZone,
      agent_profile: task.configSnapshot.role ?? "",
      workdir_path: "/home/agent",
      model: task.configSnapshot.model,
      ...JSON.parse(row?.value ?? "{}"),
    }
  }
  if (request.method === "settings.update") {
    const input = z.record(z.string(), z.unknown()).parse(request.params.values)
    const current = (await executeHostRequest(
      task,
      segment,
      action,
      reference,
      { ...request, method: "settings.get" },
      sequence,
      signal
    )) as Record<string, unknown>
    if (typeof input.timezone === "string") {
      new Intl.DateTimeFormat("en", { timeZone: input.timezone })
      await pool.query("UPDATE owners SET time_zone=$2 WHERE user_id=$1", [
        task.ownerId,
        input.timezone,
      ])
    }
    if (typeof input.workdir_path === "string" && input.workdir_path !== "/home/agent")
      throw new Error("OwnDesk plugin workdir is /home/agent")
    for (const name of [
      "api_keys",
      "secrets",
      "auth_password",
      "root_password",
      "rfc_password",
    ])
      if (Object.hasOwn(input, name))
        throw new Error(`Use plugin credentials for ${name}`)

    const parsed = pluginConfigCredentials({ ...current, ...input })
    const client = await pool.connect()
    try {
      await client.query("BEGIN")
      await savePluginSecrets(reference.id, parsed.secrets, client)
      await client.query(
        "INSERT INTO settings(key,value,updated_at) VALUES($1,$2,now()) ON CONFLICT(key) DO UPDATE SET value=$2,updated_at=now()",
        [`plugins.agentZero.settings.${reference.id}`, JSON.stringify(parsed.config)]
      )
      await client.query("COMMIT")
    } catch (error) {
      await client.query("ROLLBACK")
      throw error
    } finally {
      client.release()
    }
    return parsed.config
  }
  if (
    request.method.startsWith("context.") &&
    !["context.history", "context.list"].includes(request.method)
  ) {
    const { pluginContextCall } = await import("./agent-zero-context")
    return pluginContextCall(task, segment, sequence, request.method, request.params)
  }
  if (request.method === "events.emit") {
    const { appendEvent } = await import("@/lib/task-events")
    await appendEvent(task.id, `plugin-event:${sequence}`, "plugin_event", {
      plugin: reference.id,
      ...request.params,
    })
    return { emitted: true }
  }
  if (request.method.startsWith("memory.")) {
    const { assertAgentControl } = await import("@/lib/workstation")
    const control = await assertAgentControl(task.id, task.agentId, segment)
    if (["memory.insert", "memory.update", "memory.delete"].includes(request.method)) {
      const { executeMemoryTool } = await import("./memory")
      const docs = z
        .array(
          z.object({
            id: z.string().optional(),
            text: z.string().max(2000000).optional(),
            metadata: z.record(z.string(), z.unknown()).optional(),
          })
        )
        .parse(request.params.documents)
      const ids: string[] = []
      for (const [index, doc] of docs.entries()) {
        const name =
          request.method === "memory.insert"
            ? "memory_write"
            : request.method === "memory.update"
              ? "memory_update"
              : "memory_forget"
        if (name !== "memory_write" && !doc.id) throw new Error("Memory id is required")
        if (name !== "memory_forget" && !doc.text)
          throw new Error("Memory text is required")
        const result = await executeMemoryTool(
          task.id,
          segment,
          action,
          name,
          { id: doc.id, note: doc.text },
          control.epoch,
          {
            key: `plugin-memory:${segment}:${action}:${request.number}:${index}`,
            id: reference.id,
            metadata: doc.metadata,
          }
        )
        if (!result.ok) throw new Error(String(result.output.error))
        ids.push(String(result.output.id ?? doc.id))
      }
      return ids
    }
    if (request.method === "memory.read") {
      const { memoryView } = await import("@/lib/companion/memory")
      const view = await memoryView(task.agentId)
      const rows = [...view.notes, ...view.summaries]
      const ids = request.params.ids
        ? z.array(z.string()).parse(request.params.ids)
        : null
      const metadata = (
        await pool.query("SELECT key,value FROM settings WHERE key LIKE $1", [
          `plugins.agentZero.memory.${task.agentId}.%`,
        ])
      ).rows
      return rows
        .filter((row) => !ids || ids.includes(row.id))
        .map((row) => ({
          id: row.id,
          text: row.content,
          metadata: {
            area: "main",
            ...JSON.parse(
              metadata.find((m) => m.key.endsWith("." + row.id))?.value ?? "{}"
            ),
            id: row.id,
          },
        }))
    }
  }
  if (request.method === "context.history") {
    const { withdrawnMemory } = await import("@/lib/companion/forgotten")
    const contextId = typeof request.params.id === "string" ? request.params.id : task.id
    const { pluginContext } = await import("./agent-zero-context")
    const registered = await pluginContext(task.ownerId, contextId)
    const target = (
      await pool.query(
        "SELECT id,goal,agent_id,thread_id,config_snapshot FROM tasks WHERE (id=$1 OR thread_id=$1) AND owner_id=$2 ORDER BY created_at DESC LIMIT 1",
        [registered?.taskId ?? contextId, task.ownerId]
      )
    ).rows[0]
    if (!target) throw new Error("Context does not belong to this owner and agent")
    const privacy = await withdrawnMemory(target.agent_id)
    const turns = target.thread_id
      ? (
          await pool.query(
            "SELECT id,role,parts,created_at FROM messages WHERE thread_id=$1 ORDER BY created_at,id",
            [target.thread_id]
          )
        ).rows
      : []
    const history = turns.map((m) => ({
      id: m.id,
      role: m.role,
      content: m.parts
        .filter((p: { type: string }) => p.type === "text")
        .map((p: { text: string }) => p.text)
        .join("\n"),
    }))
    if (!target.thread_id)
      history.push({ id: target.id, role: "user", content: target.goal })
    const decisions = (
      await pool.query(
        "SELECT result FROM task_model_decisions WHERE task_id=$1 AND segment_no>0 AND decision_no>0 AND status='succeeded' ORDER BY segment_no,decision_no",
        [target.id]
      )
    ).rows
    history.push(
      ...decisions
        .filter((row) => row.result.text)
        .map((row) => ({ id: "", role: "assistant", content: row.result.text }))
    )
    return history
      .filter((m) => !privacy.ids.has(m.id))
      .map((m) => ({ ...m, content: privacy.text(m.content) }))
  }
  if (request.method === "context.list") {
    const created = (
      await pool.query("SELECT value FROM settings WHERE key LIKE $1", [
        `plugins.agentZero.context.${task.ownerId}.%`,
      ])
    ).rows
      .map((row) => JSON.parse(row.value))
      .filter((context) => !context.removed)
    const chats = (
      await pool.query(
        "SELECT DISTINCT ON (COALESCE(thread_id,id)) COALESCE(thread_id,id) AS id,agent_id AS \"agentId\",goal AS name,status,result FROM tasks WHERE owner_id=$1 AND source<>'plugin_service' ORDER BY COALESCE(thread_id,id),created_at DESC",
        [task.ownerId]
      )
    ).rows
    return [
      ...created,
      ...chats
        .filter(
          (row) =>
            !created.some(
              (context) => context.threadId === row.id || context.taskId === row.id
            )
        )
        .map((row) => ({ ...row, data: {} })),
    ]
  }
  throw new Error(`Plugin host interface ${request.method} is not implemented`)
}

export async function handlePluginHostRequest(
  task: Task,
  segment: number,
  action: number,
  reference: AgentZeroPluginReference,
  raw: unknown,
  signal: AbortSignal
): Promise<PluginHostResponse | undefined> {
  const request = requestSchema.parse(raw)
  const lease = await pool.connect()
  const lock = [task.id, `${segment}:${action}:${request.number}`]
  try {
    const claimed = (
      await lease.query(
        "SELECT pg_try_advisory_lock(hashtext($1),hashtext($2)) AS held",
        lock
      )
    ).rows[0].held
    if (!claimed) return
    const credentials = await readPluginSecrets(reference.id, [
      ...new Set([
        ...(reference.secretKeys ?? []),
        ...(await pluginSecretKeys(reference.id)),
      ]),
    ])
    if (["plugin.config.save", "settings.update"].includes(request.method))
      Object.assign(
        credentials,
        pluginConfigCredentials(request.params.values as Record<string, unknown>).secrets
      )
    const mask = (value: unknown): unknown => maskPluginValues(value, credentials)
    const intent = await journalRequest(task, segment, action, reference, request, mask)
    if (request.method === "secrets.load") {
      const { assertAgentControl } = await import("@/lib/workstation")
      await assertAgentControl(task.id, task.agentId, segment)
      const values = credentials
      const { appendEvent } = await import("@/lib/task-events")
      await appendEvent(task.id, intent.key + ":released", "plugin_credentials_used", {
        plugin: reference.id,
        names: Object.keys(values),
      })
      return { ok: true, value: values }
    }
    if (intent.saved) return intent.saved
    const { assertAgentControl } = await import("@/lib/workstation")
    await assertAgentControl(task.id, task.agentId, segment)
    signal.throwIfAborted()
    let response: PluginHostResponse
    try {
      response = {
        ok: true,
        value: await executeHostRequest(
          task,
          segment,
          action,
          reference,
          request.method === "model.call"
            ? (mask(request) as PluginHostRequest)
            : request,
          intent.sequence,
          signal
        ),
      }
    } catch (error) {
      if (signal.aborted) throw error
      response = {
        ok: false,
        error: redactSecrets(error instanceof Error ? error.message : String(error)),
      }
    }
    const client = await pool.connect()
    try {
      await client.query("BEGIN")
      await appendEventInTransaction(
        client,
        task.id,
        intent.key + ":result",
        "plugin_host_result",
        mask(response) as Record<string, unknown>
      )
      await client.query("COMMIT")
    } catch (error) {
      await client.query("ROLLBACK")
      throw error
    } finally {
      client.release()
    }
    return mask(response) as PluginHostResponse
  } finally {
    await lease.query("SELECT pg_advisory_unlock(hashtext($1),hashtext($2))", lock)
    lease.release()
  }
}

export async function servePluginHost(
  task: Task,
  segment: number,
  action: number,
  reference: AgentZeroPluginReference,
  signal: AbortSignal,
  fixedContainer?: string
) {
  const actionId = `${task.id}-s${segment}-a${action}`
  const root = `/home/agent/.local/share/personal-agent/agent-zero/${reference.id}/${reference.commit}`
  // ponytail: serial host calls reuse the paid-request gate; per-call concurrency can be added after measured need.
  while (!signal.aborted) {
    const container =
      fixedContainer ??
      (
        await pool.query(
          "SELECT container_name FROM workstation_control WHERE agent_id=$1",
          [task.agentId]
        )
      ).rows[0]?.container_name
    if (container) {
      const pending = await docker(["exec", "-i", container, "python3", "-c", exchange], {
        input: JSON.stringify({ op: "read", root, action: actionId }),
        timeoutMs: 30000,
      })
      for (const raw of JSON.parse(pending.stdout.toString()) as unknown[]) {
        if (signal.aborted) break
        const request = requestSchema.parse(raw)
        const response = await handlePluginHostRequest(
          task,
          segment,
          action,
          reference,
          request,
          signal
        )
        if (response)
          await docker(["exec", "-i", container, "python3", "-c", exchange], {
            input: JSON.stringify({
              op: "write",
              root,
              action: actionId,
              number: request.number,
              response,
            }),
            timeoutMs: 30000,
          })
      }
    }
    if (!signal.aborted) await delay(200, undefined, { signal })
  }
}

export async function withPluginHost<T>(
  task: Task,
  segment: number,
  action: number,
  reference: AgentZeroPluginReference,
  operation: () => Promise<T>,
  fixedContainer?: string
): Promise<T> {
  if (reference.runtime !== 3) return operation()
  const stop = new AbortController()
  const effect = operation()
  const service = servePluginHost(
    task,
    segment,
    action,
    reference,
    stop.signal,
    fixedContainer
  ).catch(async (error) => {
    if (stop.signal.aborted) throw error
    const { workspaceRow, quiesceWorkstation } = await import("@/lib/workstation")
    const row = await workspaceRow(task.agentId)
    if (fixedContainer)
      await docker(["stop", "--time", "5", fixedContainer], { timeoutMs: 15000 })
    if (row.activeTaskId === task.id && row.activeSegment === segment) {
      await quiesceWorkstation(task.agentId, row.epoch, false, true)
      await Promise.allSettled([effect])
    }
    throw error
  })
  try {
    return await Promise.race([
      effect,
      service.then(() => {
        throw new Error("Plugin service stopped before the action finished")
      }),
    ])
  } finally {
    stop.abort()
    await Promise.allSettled([service])
  }
}
