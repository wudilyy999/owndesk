import { readFile, readdir } from "node:fs/promises"
import path from "node:path"
import { z } from "zod"
import type { Task } from "@/db/schema"
import {
  allowedPluginCall,
  pluginReferenceSchema,
  type AgentZeroPluginPackage,
  type AgentZeroPluginReference,
  type PluginOperation,
} from "@/lib/agent-zero"
import { loadAgentZeroPackage } from "@/lib/agent-zero-plugins"
import { readPluginSecrets, maskPluginValues } from "@/lib/agent-zero-secrets"
import { docker } from "@/lib/docker"
import { assertAgentControl, controller, workspaceRow } from "@/lib/workstation"
import { executeAction, requestReview, type ActionResult } from "./actions"
import { withPluginHost } from "./agent-zero-host"

// This fixed bootstrap only copies the pinned package. It never imports plugin code.
export const prepareAgentZeroSource = `import base64, json, pathlib, sys, hashlib, shutil, datetime, re

p = json.load(sys.stdin)
r = pathlib.Path(p["root"])
r.mkdir(parents=True, exist_ok=True)
r = r.resolve()
adopt = p.get("adoptData", True)
active_file = r.parent / ".pa-active.json"
active = json.loads(active_file.read_text())["commit"] if active_file.exists() else None
if active is None and adopt:
    previous = [
        d
        for d in r.parent.iterdir()
        if d.is_dir() and re.fullmatch("[a-f0-9]{40}", d.name) and d != r
    ]
    if len(previous) > 1:
        raise ValueError(
            "Select a plugin data base version before upgrading this legacy multi-version directory"
        )
    if previous:
        active = previous[0].name
migration = {}
prior_migration = (
    json.loads((r / ".pa-migration.json").read_text())
    if (r / ".pa-migration.json").exists()
    else {}
)
if (
    adopt
    and active
    and active != r.name
    and not (
        prior_migration.get("from") == active
        and prior_migration.get("status") == "staged"
    )
):
    old = r.parent / active
    excluded = {
        "lib",
        "node_modules",
        "vendor",
        "venv",
        ".venv",
        ".cache",
        "__pycache__",
        ".git",
        ".pytest_cache",
        ".pa-python",
        ".pa-runtime",
        ".pa-host",
        ".pa-results",
        ".pa-services",
        ".pa-backups",
    }
    original = (
        json.loads((old / ".pa-source.json").read_text())
        if (old / ".pa-source.json").exists()
        else {}
    )
    for file in old.rglob("*"):
        relative = file.relative_to(old)
        if (
            not file.is_file()
            or file.is_symlink()
            or any(part in excluded for part in relative.parts)
        ):
            continue
        if len(relative.parts) == 1 and file.name.startswith(".pa-"):
            continue
        if file.suffix in {".pid", ".log", ".pyc"}:
            continue
        if (
            not original
            and relative.parts[0] not in {"data", "cache", "stats", "ccr", ".pa-state"}
            and file.name not in {"config.json", "state.json"}
        ):
            continue
        data = file.read_bytes()
        if str(relative) in original and (
            original[str(relative)] == hashlib.blake2b(data).hexdigest()
            or file.suffix
            not in {".json", ".yaml", ".yml", ".toml", ".db", ".sqlite", ".sqlite3"}
        ):
            continue
        migration[str(relative)] = data
    backup = (
        r.parent
        / ".pa-backups"
        / (
            datetime.datetime.now(datetime.timezone.utc).strftime("%Y%m%dT%H%M%S%f")
            + "-"
            + active[:12]
            + "-"
            + r.name[:12]
        )
    )
    backup.mkdir(parents=True, exist_ok=True)
    for name, data in migration.items():
        file = backup / name
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_bytes(data)
    (backup / "manifest.json").write_text(
        json.dumps(
            {
                "from": active,
                "to": r.name,
                "files": [
                    {
                        "path": name,
                        "bytes": len(data),
                        "digest": hashlib.blake2b(data).hexdigest(),
                    }
                    for name, data in migration.items()
                ],
            }
        )
    )
    (r / ".pa-migration.json").write_text(
        json.dumps(
            {
                "from": active,
                "to": r.name,
                "backup": str(backup),
                "files": len(migration),
                "status": "staged",
            }
        )
    )
if adopt:
    (r / ".pa-adoption.json").write_text(json.dumps({"commit": r.name}))
mutable = {".json", ".yaml", ".yml", ".toml", ".db", ".sqlite", ".sqlite3"}
source_manifest = (
    json.loads((r / ".pa-source.json").read_text())
    if (r / ".pa-source.json").exists()
    else {}
)
for name, value in p["files"].items():
    t = (r / name).resolve()
    if not t.is_relative_to(r):
        raise ValueError("Plugin path escaped its package")
    if (
        t.exists()
        and t.suffix in mutable
        and name in source_manifest
        and hashlib.blake2b(t.read_bytes()).hexdigest() != source_manifest[name]
    ):
        continue
    t.parent.mkdir(parents=True, exist_ok=True)
    tmp = t.with_name(t.name + ".pa-copy")
    tmp.write_bytes(base64.b64decode(value, validate=True))
    tmp.replace(t)
for name, data in migration.items():
    t = (r / name).resolve()
    if not t.is_relative_to(r):
        raise ValueError("Plugin data escaped its directory")
    t.parent.mkdir(parents=True, exist_ok=True)
    t.write_bytes(data)
(r / ".pa-source.json").write_text(
    json.dumps(
        {
            name: hashlib.blake2b(base64.b64decode(value)).hexdigest()
            for name, value in p["files"].items()
        }
    )
)
for name, value in p.get("runtimeFiles", {}).items():
    t = (r / ".pa-runtime" / name).resolve()
    if not t.is_relative_to(r / ".pa-runtime"):
        raise ValueError("Runtime path escaped its directory")
    t.parent.mkdir(parents=True, exist_ok=True)
    t.write_text(value, encoding="utf-8")
(r / ".pa-bridge.py").write_text(p["bridge"], encoding="utf-8")
`

export const agentZeroRoot = (id: string, commit: string) =>
  `/home/agent/.local/share/personal-agent/agent-zero/${id}/${commit}`

export function agentZeroShellInput(
  reference: AgentZeroPluginReference,
  raw: unknown,
  task: Pick<Task, "id" | "configSnapshot"> & Partial<Pick<Task, "threadId">>
) {
  const { call } = allowedPluginCall([reference], raw)
  const request = JSON.stringify({
    ...call,
    ...(reference.runtime !== undefined
      ? {
          runtime: reference.runtime,
          python_requirements: reference.pythonRequirements ?? [],
        }
      : {}),
    config: reference.config,
    context_id: task.configSnapshot.pluginContextId ?? task.threadId ?? task.id,
    agent_name: task.configSnapshot.name ?? "OwnDesk",
  })
  if (Buffer.byteLength(request) > 60000)
    throw new Error("Plugin tool arguments exceed 60 KiB")
  return {
    command: `python3 '${agentZeroRoot(reference.id, reference.commit)}/.pa-bridge.py' <<'PA_PLUGIN_REQUEST'\n${request}\nPA_PLUGIN_REQUEST`,
    cwd: "/home/agent",
    timeout: reference.runtime !== undefined ? 600 : 120,
  }
}

export function agentZeroOperationShellInput(
  reference: AgentZeroPluginReference,
  operation: PluginOperation,
  task: Pick<Task, "id" | "configSnapshot"> & Partial<Pick<Task, "threadId">>
) {
  const request = JSON.stringify({
    plugin: reference.id,
    tool: "__operation",
    args: {},
    runtime: 3,
    python_requirements: reference.pythonRequirements ?? [],
    config: reference.config,
    context_id: operation.contextId ?? task.id,
    agent_name: task.configSnapshot.name ?? "OwnDesk",
    operation,
    defer_data_commit: task.configSnapshot.pluginOperation?.kind === "install",
  })
  if (Buffer.byteLength(request) > 60000)
    throw new Error("Plugin operation input exceeds 60 KiB")
  return {
    command: `${operation.kind === "script" ? "sudo -n --preserve-env=PA_ACTION_ID,HOME " : ""}python3 '${agentZeroRoot(reference.id, reference.commit)}/.pa-bridge.py' <<'PA_PLUGIN_REQUEST'\n${request}\nPA_PLUGIN_REQUEST`,
    cwd: "/home/agent",
    timeout: 600,
  }
}

export async function prepareAgentZeroPackage(
  container: string,
  pkg: AgentZeroPluginPackage,
  runtime = pkg.runtime,
  adoptData = true
) {
  const bridge = await readFile(path.resolve("scripts/agent-zero-bridge.py"), "utf8")
  const runtimeRoot = path.resolve("scripts/agent-zero-compat")
  const names = (await readdir(runtimeRoot, { recursive: true }))
    .filter((name) => name.endsWith(".py") || name === "LICENSE")
    .sort()
  const runtimeFiles = Object.fromEntries(
    await Promise.all(
      names.map(
        async (name) =>
          [
            name.replaceAll("\\", "/"),
            await readFile(path.join(runtimeRoot, name), "utf8"),
          ] as const
      )
    )
  )
  await docker(["exec", "-i", container, "python3", "-c", prepareAgentZeroSource], {
    input: JSON.stringify({
      root: agentZeroRoot(pkg.id, pkg.commit),
      files: pkg.files,
      bridge,
      runtimeFiles,
      adoptData,
    }),
    timeoutMs: 30000,
  })
  if (runtime === 3)
    await docker(
      [
        "exec",
        "-u",
        "root",
        "-i",
        container,
        "python3",
        "-c",
        `import json,pathlib,os,pwd
p=json.load(__import__("sys").stdin)
base=pathlib.Path("/home/agent/.local/share/personal-agent/agent-zero/platform")
for name in ("usr/plugins","usr/chats","usr/projects","tmp"):
 d=base/name;d.mkdir(parents=True,exist_ok=True)
 owner=pwd.getpwnam("agent");os.chown(d,owner.pw_uid,owner.pw_gid)
a0=pathlib.Path("/a0")
if a0.exists() and a0.resolve()!=base.resolve(): raise ValueError("Existing /a0 is not OwnDesk's compatibility directory")
if not a0.is_symlink(): a0.symlink_to(base,target_is_directory=True)
link=base/"usr/plugins"/p["plugin"]
temporary=link.with_name(link.name+".next")
if temporary.is_symlink(): temporary.unlink()
temporary.symlink_to(p["root"],target_is_directory=True)
os.replace(temporary,link)
`,
      ],
      {
        input: JSON.stringify({
          plugin: pkg.id,
          root: agentZeroRoot(pkg.id, pkg.commit),
        }),
        timeoutMs: 30000,
      }
    )
}

export async function executeAgentZeroTool(
  task: Task,
  segmentNo: number,
  actionNo: number,
  raw: unknown,
  epoch: number,
  ownerMessageSeq?: number
): Promise<ActionResult> {
  let reference, call
  try {
    ;({ reference, call } = allowedPluginCall(
      task.configSnapshot.agentZeroPlugins ?? [],
      raw
    ))
  } catch (error) {
    return { ok: false, output: { error: (error as Error).message } }
  }
  const input = agentZeroShellInput(reference, call, task)
  return executePluginShell(
    task,
    segmentNo,
    actionNo,
    reference,
    input,
    call.tool,
    epoch,
    ownerMessageSeq
  )
}

export async function executeAgentZeroOperation(
  task: Task,
  segmentNo: number,
  actionNo: number,
  operation: PluginOperation,
  epoch: number
): Promise<ActionResult> {
  const reference = task.configSnapshot.agentZeroPlugins!.find(
    (item) => item.id === operation.plugin
  )!
  const pkg = await loadAgentZeroPackage(reference.id, reference.commit)
  const { validatePluginOperation } = await import("@/lib/agent-zero")
  validatePluginOperation(pkg, operation)
  if (operation.kind === "install")
    return executePluginInstallation(task, segmentNo, actionNo, operation, epoch)
  const result = await executePluginShell(
    task,
    segmentNo,
    actionNo,
    reference,
    agentZeroOperationShellInput(reference, operation, task),
    operation.entry,
    epoch
  )
  if (operation.kind === "api" && result.ok && result.output.additional) {
    const state = (result.output.additional as { apiWorker?: unknown }).apiWorker
    if (state)
      await (
        await import("./agent-zero-services")
      ).rememberPluginService(
        task,
        {
          plugin: operation.plugin,
          kind: "service",
          entry: operation.entry,
          method: "start",
          input: { serviceId: "api", apiWorker: true },
        },
        state
      )
  }
  if (operation.kind === "service" && result.ok && result.output.additional)
    await (
      await import("./agent-zero-services")
    ).rememberPluginService(
      task,
      operation,
      (result.output.additional as { service: unknown }).service
    )
  return result
}

async function executePluginShell(
  task: Task,
  segmentNo: number,
  actionNo: number,
  reference: AgentZeroPluginReference,
  input: { command: string; cwd: string; timeout: number },
  entry: string,
  epoch: number,
  ownerMessageSeq?: number
) {
  const recorded =
    reference.runtime === 3
      ? (
          await (
            await import("@/db")
          ).pool.query(
            "SELECT status FROM task_actions WHERE task_id=$1 AND segment_no=$2 AND action_no=$3",
            [task.id, segmentNo, actionNo]
          )
        ).rows[0]
      : undefined
  const dispatchNeeded = !recorded || recorded.status === "intent"
  const backend =
    reference.runtime === 3 && dispatchNeeded
      ? await (
          await import("./agent-zero-runtime")
        ).pluginActionBackend(task.agentId, reference)
      : undefined
  const operation = () =>
    executeAction(
      task.id,
      segmentNo,
      actionNo,
      "shell",
      input,
      epoch,
      async () => {
        const workspace = await assertAgentControl(task.id, task.agentId)
        if (workspace.epoch !== epoch)
          return { rejected: "Control changed before plugin preparation" }
        const pkg = await loadAgentZeroPackage(reference.id, reference.commit)
        const row = await workspaceRow(task.agentId)
        const { installedAgentZeroPlugins } = await import("@/lib/agent-zero-plugins")
        const installation = (await installedAgentZeroPlugins()).find(
          (item) => item.id === reference.id
        )
        await prepareAgentZeroPackage(
          backend?.containerName ?? row.containerName,
          pkg,
          reference.runtime,
          task.configSnapshot.pluginOperation?.kind === "install"
            ? task.configSnapshot.pluginOperation.commit === reference.commit
            : installation?.commit === reference.commit
        )
        const current = await assertAgentControl(task.id, task.agentId)
        return current.epoch === epoch
          ? { authorized: true }
          : { rejected: "Control changed during plugin preparation" }
      },
      ownerMessageSeq,
      backend
    )
  const result = dispatchNeeded
    ? await withPluginHost(
        task,
        segmentNo,
        actionNo,
        reference,
        operation,
        backend?.containerName
      )
    : await operation()
  if (!result.ok || result.needsReview || result.stale) return result
  const output = String(result.output.output ?? "")
  if (result.output.exitCode !== 0)
    return requestReview(
      task.id,
      segmentNo,
      actionNo,
      task.agentId,
      "shell",
      `Plugin ${reference.id}/${entry} exited without a confirmed result; inspect its effects before continuing.`,
      { exitCode: result.output.exitCode, output }
    )
  const current = await assertAgentControl(task.id, task.agentId)
  const file = await controller<{ content: string; truncated: boolean }>(
    task.agentId,
    "/fs_read",
    {
      epoch: current.epoch,
      path: `${agentZeroRoot(reference.id, reference.commit)}/.pa-results/${task.id}-s${segmentNo}-a${actionNo}.json`,
    }
  )
  if (file.truncated)
    return {
      ok: false,
      output: {
        error:
          "Plugin result exceeds the 1 MiB read limit; read the saved result file in smaller parts.",
        ...result.output,
      },
    }
  const receipt = z
    .object({
      message: z.string(),
      breakLoopRequested: z.boolean(),
      additional: z.unknown(),
      ok: z.literal(false).optional(),
      rejectedBeforeEffect: z.literal(true).optional(),
      phase: z.literal("prepare").optional(),
    })
    .parse(JSON.parse(file.content))
  return {
    ok: receipt.ok !== false,
    output: maskPluginValues(
      { plugin: reference.id, tool: entry, ...receipt },
      await readPluginSecrets(reference.id, reference.secretKeys ?? [])
    ),
  }
}

async function executePluginInstallation(
  task: Task,
  segment: number,
  action: number,
  operation: PluginOperation,
  epoch: number
): Promise<ActionResult> {
  const candidate = task.configSnapshot.agentZeroPlugins!.find(
    (item) => item.id === operation.plugin && item.commit === operation.commit
  )!
  const pkg = await loadAgentZeroPackage(candidate.id, candidate.commit)
  let number = action
  const stages: { stage: string; actionNo: number; commit: string }[] = []
  async function stage(
    reference: AgentZeroPluginReference,
    phase: string,
    input: PluginOperation
  ) {
    const scoped = {
      ...task,
      configSnapshot: { ...task.configSnapshot, agentZeroPlugins: [reference] },
    }
    const result = await executeAgentZeroOperation(
      scoped,
      segment,
      ++number,
      input,
      epoch
    )
    if (!result.ok || result.needsReview || result.stale) return result
    stages.push({ stage: phase, actionNo: number, commit: reference.commit })
    await (
      await import("@/lib/task-events")
    ).appendEvent(
      task.id,
      `plugin-install:${number}`,
      "plugin_installation_stage",
      stages.at(-1)!
    )
    return result
  }
  const previous = operation.priorCommit
    ? task.configSnapshot.agentZeroPlugins!.find(
        (item) => item.id === operation.plugin && item.commit === operation.priorCommit
      )
    : undefined
  for (const service of (operation.input.services ?? []) as {
    id: string
    commit: string
    operation: PluginOperation
  }[]) {
    const source = await loadAgentZeroPackage(candidate.id, service.commit)
    const reference = pluginReferenceSchema.parse({
      ...source,
      runtime: 3,
      secretKeys: previous?.secretKeys ?? candidate.secretKeys,
      config: previous?.config ?? candidate.config,
    })
    const stopped = await stage(reference, "stop-background", {
      ...service.operation,
      method: "stop",
      input: { ...service.operation.input, serviceId: service.id },
    })
    if (!stopped.ok || stopped.needsReview || stopped.stale) return stopped
  }
  const methods = (source: typeof pkg) =>
    source.files["hooks.py"]
      ? [
          ...Buffer.from(source.files["hooks.py"], "base64")
            .toString()
            .matchAll(/^(?:async )?def (install|pre_update|post_update|uninstall)\(/gm),
        ].map((match) => match[1])
      : []
  if (previous && previous.commit !== candidate.commit) {
    const old = await loadAgentZeroPackage(previous.id, previous.commit)
    if (methods(old).includes("pre_update")) {
      const result = await stage(previous, "pre-update", {
        plugin: previous.id,
        kind: "hook",
        entry: "hooks.py",
        method: "pre_update",
        input: {},
      })
      if (!result.ok || result.needsReview || result.stale) return result
    }
  }
  const prepared = await stage(candidate, "dependencies-and-data-backup", {
    plugin: candidate.id,
    kind: "prepare",
    entry: ".pa-dependencies",
    input: {},
  })
  if (!prepared.ok || prepared.needsReview || prepared.stale) return prepared
  if (Object.hasOwn(pkg.files, "initialize.py")) {
    const result = await stage(candidate, "original-initializer", {
      plugin: candidate.id,
      kind: "script",
      entry: "initialize.py",
      input: {},
    })
    if (!result.ok || result.needsReview || result.stale) return result
  }
  const hook =
    previous &&
    previous.commit !== candidate.commit &&
    methods(pkg).includes("post_update")
      ? "post_update"
      : "install"
  if (methods(pkg).includes(hook)) {
    const result = await stage(candidate, hook, {
      plugin: candidate.id,
      kind: "hook",
      entry: "hooks.py",
      method: hook,
      input: {},
    })
    if (!result.ok || result.needsReview || result.stale) return result
  }
  await assertAgentControl(task.id, task.agentId, segment)
  await (
    await import("@/lib/agent-zero-plugins")
  ).activateAgentZeroPlugin(pkg, operation.priorCommit)
  const container = await (
    await import("./agent-zero-runtime")
  ).ensurePluginRuntime(task.agentId, candidate)
  await docker([
    "exec",
    container,
    "python3",
    "-c",
    `import importlib.util,pathlib;r=pathlib.Path(${JSON.stringify(agentZeroRoot(candidate.id, candidate.commit))});s=importlib.util.spec_from_file_location("bridge",r/".pa-bridge.py");m=importlib.util.module_from_spec(s);s.loader.exec_module(m);m.commit_data_version(r)`,
  ])
  return {
    ok: true,
    output: {
      message: "Plugin installation completed",
      additional: {
        commit: candidate.commit,
        priorCommit: operation.priorCommit,
        stages,
        dataRetained: true,
        stoppedBackgroundServices:
          (operation.input.services as unknown[] | undefined)?.length ?? 0,
      },
    },
  }
}
