import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { spawn } from "node:child_process"
import { once } from "node:events"
import { createServer } from "node:http"
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises"
import { setTimeout as delay } from "node:timers/promises"
import path from "node:path"
import { docker, dockerRaw } from "@/lib/docker"

const evidence = path.resolve(
  process.env.A0_EVIDENCE_DIR ?? "data/experiments/agent-zero-services"
)
const cache = process.env.A0_PLUGIN_SOURCE_DIR!
assert(cache)
await mkdir(evidence, { recursive: true })
const database = `owndesk-a0-services-pg-${randomUUID().slice(0, 8)}`
const services: { child: ReturnType<typeof spawn>; name: string; output: string }[] = []
let pool: import("pg").Pool | undefined
let passed = false
let modelRequests = 0
const prompts: string[] = []
const model = createServer((request, response) => {
  void (async () => {
    let raw = ""
    for await (const chunk of request) raw += chunk
    const input = JSON.parse(raw)
    prompts.push(String(input.messages[0].content))
    modelRequests++
    response.writeHead(200, { "Content-Type": "application/json" }).end(
      JSON.stringify({
        id: "original-extension-fixture",
        object: "chat.completion",
        created: 1,
        model: input.model,
        choices: [
          {
            index: 0,
            message: { role: "assistant", content: "Sure! Original extension answer." },
            finish_reason: "stop",
          },
        ],
        usage: { prompt_tokens: 100, completion_tokens: 20 },
      })
    )
  })().catch((error) => response.writeHead(500).end(String(error)))
})
async function start(name: string, args: string[]) {
  const child = spawn(process.execPath, args, {
    env: process.env,
    detached: process.platform !== "win32",
  })
  const record = { child, name, output: "" }
  child.stdout!.on("data", (part) => (record.output += part))
  child.stderr!.on("data", (part) => (record.output += part))
  services.push(record)
  return record
}
async function stop(record: (typeof services)[number]) {
  if (record.child.exitCode === null && record.child.signalCode === null) {
    if (process.platform !== "win32") process.kill(-record.child.pid!, "SIGTERM")
    else record.child.kill("SIGTERM")
    await once(record.child, "exit")
  }
}
async function sourceFiles(
  directory: string,
  base = directory,
  out: Record<string, string> = {}
) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if ([".git", ".done", "__pycache__", "node_modules"].includes(entry.name)) continue
    const file = path.join(directory, entry.name)
    if (entry.isDirectory()) await sourceFiles(file, base, out)
    else if (entry.isFile())
      out[path.relative(base, file).replaceAll("\\", "/")] = (
        await readFile(file)
      ).toString("base64")
  }
  return out
}
try {
  await docker([
    "run",
    "-d",
    "--name",
    database,
    "--memory",
    "256m",
    "--cpus",
    "0.5",
    "-e",
    "POSTGRES_PASSWORD=test",
    "-e",
    "POSTGRES_DB=plugin_services",
    "-p",
    "127.0.0.1:18063:5432",
    "postgres:16.15-alpine",
  ])
  for (
    let i = 0;
    i < 100 &&
    (await dockerRaw(["exec", database, "pg_isready", "-U", "postgres"])).exitCode !== 0;
    i++
  )
    await delay(100)
  Object.assign(process.env, {
    DATABASE_URL: "postgresql://postgres:test@127.0.0.1:18063/plugin_services",
    APP_URL: "http://127.0.0.1:18064",
    WORKER_PORT: "18065",
    WORKER_HOST: "127.0.0.1",
    WORKSTATION_MEMORY_MB: "1024",
    WORKSTATION_CPUS: "1",
    WORKSTATION_IDLE_MINUTES: "0",
    BETTER_AUTH_SECRET: "public-service-owner-fixture-secret-0000001",
    MASTER_KEY: "0".repeat(64),
    INSTALL_ID: "00000002-0000-4000-8000-000000000000",
    OWNER_EMAIL: "plugin-services@example.invalid",
    OWNER_PASSWORD: "public-service-fixture-password-0001",
    CUSTOM_API_KEY: "public-local-extension-fixture",
    CUSTOM_BASE_URL: "http://127.0.0.1:18066/v1",
    ARTIFACT_DIR: path.join(evidence, "artifacts"),
    EVOLUTION_DIR: path.join(evidence, "evolution"),
  })
  const migration = await start("migration", ["--import", "tsx", "scripts/migrate.ts"])
  await once(migration.child, "exit")
  assert.equal(migration.child.exitCode, 0, migration.output)
  const initialized = await start("owner", ["--import", "tsx", "scripts/owner.ts"])
  await once(initialized.child, "exit")
  assert.equal(initialized.child.exitCode, 0, initialized.output)
  pool = (await import("@/db")).pool
  const agentId = (await pool.query("SELECT id FROM agents LIMIT 1")).rows[0].id
  const ownerId = (await pool.query("SELECT user_id FROM owners")).rows[0].user_id
  const { inspectAgentZeroPlugin } = await import("@/lib/agent-zero")
  const index = JSON.parse(await readFile(path.join(cache, "index.json"), "utf8")).plugins
  const registry = []
  for (const id of ["agui_provider", "caveman"]) {
    const pkg = inspectAgentZeroPlugin(
      await sourceFiles(path.join(cache, "src", id)),
      index[id].github,
      index[id].commit
    )
    await pool.query("INSERT INTO settings(key,value,updated_at) VALUES($1,$2,now())", [
      `plugins.agentZero.package.${id}.${pkg.commit}`,
      JSON.stringify(pkg),
    ])
    registry.push({
      ...pkg,
      config:
        id === "agui_provider"
          ? { ...pkg.defaults, auth_token: "public-agui-fixture-token", port: 8401 }
          : pkg.defaults,
      enabled: true,
    })
  }
  await pool.query(
    "INSERT INTO settings(key,value,updated_at) VALUES('plugins.agentZero.registry',$1,now())",
    [JSON.stringify(registry)]
  )
  async function workerReady(record: (typeof services)[number]) {
    const until = Date.now() + 90000
    while (
      !record.output.includes("Worker ready") &&
      Date.now() < until &&
      record.child.exitCode === null
    )
      await delay(100)
    assert(record.output.includes("Worker ready"), record.output.slice(-4000))
  }
  const firstWorker = await start("worker-before", ["--import", "tsx", "worker/main.ts"])
  await workerReady(firstWorker)
  const { runPluginOperation } = await import("@/lib/agent-zero-operations")
  const installed = await runPluginOperation(ownerId, {
    agentId,
    requestId: randomUUID(),
    operation: {
      plugin: "caveman",
      kind: "install",
      entry: ".pa-install",
      commit: index.caveman.commit,
      priorCommit: index.caveman.commit,
      input: {},
    },
  })
  assert(
    installed.additional.stages.some(
      (item: { stage: string }) => item.stage === "install"
    )
  )
  const lifecycleTasks = [installed.taskId]
  for (const method of ["pre_update"]) {
    const result = await runPluginOperation(ownerId, {
      agentId,
      requestId: randomUUID(),
      operation: {
        plugin: "caveman",
        kind: "hook",
        entry: "hooks.py",
        method,
        input: {},
      },
    })
    assert(result.message.includes("completed"))
    lifecycleTasks.push(result.taskId)
  }
  const startResult = await runPluginOperation(ownerId, {
    agentId,
    requestId: randomUUID(),
    operation: {
      plugin: "agui_provider",
      kind: "api",
      entry: "api/status.py",
      input: { action: "start" },
    },
  })
  const recordKey = `plugins.agentZero.service.${agentId}.agui_provider.api`
  const pluginContainer = `pa-00000002-plugin-${agentId}-agui_provider`
  const root = `/home/agent/.local/share/personal-agent/agent-zero/agui_provider/${index.agui_provider.commit}`
  async function health() {
    const until = Date.now() + 120000
    while (Date.now() < until) {
      const result = await dockerRaw([
        "exec",
        pluginContainer,
        "curl",
        "-fsS",
        "http://127.0.0.1:8401/health",
      ])
      if (result.exitCode === 0) {
        const actual = JSON.parse(result.stdout.toString())
        assert.equal(actual.protocol, "ag-ui")
        assert.equal(actual.running, true)
        return actual
      }
      await delay(200)
    }
    throw new Error("Original AG-UI server did not become healthy")
  }
  const beforeHealth = await health()
  const before = JSON.parse(
    (await pool.query("SELECT value FROM settings WHERE key=$1", [recordKey])).rows[0]
      .value
  )
  const beforeState = JSON.parse(
    (
      await docker(["exec", pluginContainer, "cat", `${root}/.pa-services/api.json`])
    ).stdout.toString()
  )
  assert.equal(beforeState.phase, "ready")
  const actualStatus = await runPluginOperation(ownerId, {
    agentId,
    requestId: randomUUID(),
    operation: {
      plugin: "agui_provider",
      kind: "api",
      entry: "api/status.py",
      input: { action: "status" },
    },
  })
  assert.equal(actualStatus.additional.api.body.running, true)
  const auth = await docker([
    "exec",
    pluginContainer,
    "curl",
    "-sS",
    "-o",
    "/tmp/original-api-auth.json",
    "-w",
    "%{http_code}",
    "-H",
    "Authorization: Bearer public-agui-fixture-token",
    "-H",
    "Content-Type: application/json",
    "-d",
    "{}",
    "http://127.0.0.1:8401/",
  ])
  assert.equal(
    auth.stdout.toString(),
    "400",
    "Original server must accept the stored credential before validating its input"
  )

  assert.match(
    actualStatus.additional.api.body.config.auth_token,
    /^(?:\[plugin credential\]|§§secret\(CONFIG_AUTH_TOKEN\))$/
  )
  const core = (
    await pool.query("SELECT container_name FROM workstation_control WHERE agent_id=$1", [
      agentId,
    ])
  ).rows[0].container_name
  await docker(["stop", "--time", "5", core])
  await health() // Background survives normal desktop shutdown.
  await stop(firstWorker)
  assert.equal(
    (
      await dockerRaw(["inspect", "--format", "{{.State.Running}}", pluginContainer])
    ).stdout
      .toString()
      .trim(),
    "false"
  )
  const restarted = await start("worker-after", ["--import", "tsx", "worker/main.ts"])
  await workerReady(restarted)
  const afterHealth = await health()
  const after = JSON.parse(
    (await pool.query("SELECT value FROM settings WHERE key=$1", [recordKey])).rows[0]
      .value
  )
  assert.notEqual(after.runId, before.runId)
  const stopped = await runPluginOperation(ownerId, {
    agentId,
    requestId: randomUUID(),
    operation: {
      plugin: "agui_provider",
      kind: "api",
      entry: "api/status.py",
      input: { action: "stop" },
    },
  })
  assert.equal(stopped.additional.api.body.running, false)
  const apiStopped = await runPluginOperation(ownerId, {
    agentId,
    requestId: randomUUID(),
    operation: {
      plugin: "agui_provider",
      kind: "service",
      entry: "api/status.py",
      method: "stop",
      input: { serviceId: "api", apiWorker: true },
    },
  })
  assert.equal(apiStopped.additional.service.phase, "stopped")
  const current = JSON.parse(
    (await pool.query("SELECT value FROM settings WHERE key=$1", [recordKey])).rows[0]
      .value
  )
  assert.equal(current.desired, false)
  const cleanupDeadline = Date.now() + 10000
  while (
    (
      await dockerRaw(["inspect", "--format", "{{.State.Running}}", pluginContainer])
    ).stdout
      .toString()
      .trim() === "true" &&
    Date.now() < cleanupDeadline
  )
    await delay(100)
  assert.notEqual(
    (
      await dockerRaw([
        "exec",
        pluginContainer,
        "curl",
        "-fsS",
        "http://127.0.0.1:8401/health",
      ])
    ).exitCode,
    0
  )
  assert.equal(
    (await pool.query("SELECT count(*)::int AS n FROM task_model_attempts")).rows[0].n,
    0
  )
  const { configureAgentZeroPlugin, installedAgentZeroPlugins } =
    await import("@/lib/agent-zero-plugins")
  const aguiInstalled = (await installedAgentZeroPlugins()).find(
    (item) => item.id === "agui_provider"
  )!
  await configureAgentZeroPlugin("agui_provider", false, aguiInstalled.config)
  await new Promise<void>((resolve) => model.listen(18066, "127.0.0.1", resolve))
  await pool.query("UPDATE agents SET model='custom/extension-fixture' WHERE id=$1", [
    agentId,
  ])
  await pool.query(
    "INSERT INTO settings(key,value,updated_at) VALUES('agent.workstationAccess','unattended',now()) ON CONFLICT(key) DO UPDATE SET value=excluded.value"
  )
  const { submitTask } = await import("@/lib/tasks")
  const { taskInputSchema } = await import("@/db/schema")
  const extensionTask = await submitTask(
    ownerId,
    "web",
    taskInputSchema.parse({
      agentId,
      goal: "/caveman ultra",
      clientRequestId: randomUUID(),
      budget: {},
    })
  )
  const until = Date.now() + 120000
  let done
  while (Date.now() < until) {
    done = (
      await pool.query("SELECT status,result,error,thread_id FROM tasks WHERE id=$1", [
        extensionTask.taskId,
      ])
    ).rows[0]
    if (["completed", "failed", "needs_review"].includes(done.status)) break
    await delay(100)
  }
  assert.equal(done.status, "completed", JSON.stringify(done))
  assert.equal(modelRequests, 1)
  assert(prompts[0].includes('<style name="caveman"'))
  const stateBytes = (
    await docker(["exec", core, "cat", "/home/agent/.caveman/state.json"])
  ).stdout
  const state = JSON.parse(stateBytes.toString())
  assert.equal(state[done.thread_id].level, "ultra")
  const stats = JSON.parse(
    (
      await docker(["exec", core, "cat", "/home/agent/.caveman/stats.json"])
    ).stdout.toString()
  )
  assert(JSON.stringify(stats).includes(done.thread_id))
  const { uninstallAgentZeroPlugin } = await import("@/lib/agent-zero-management")
  const removed = await uninstallAgentZeroPlugin(ownerId, {
    id: "caveman",
    agentId,
    requestId: randomUUID(),
  })
  assert(!removed.some((item) => item.id === "caveman"))
  assert.deepEqual(
    (await docker(["exec", core, "cat", "/home/agent/.caveman/state.json"])).stdout,
    stateBytes
  )
  const names = (
    await docker([
      "ps",
      "-a",
      "--filter",
      "label=personal-agent.install=" + process.env.INSTALL_ID,
      "--filter",
      "label=personal-agent.plugin=caveman",
      "--format",
      "{{.Names}}",
    ])
  ).stdout
    .toString()
    .trim()
  assert.equal(names, "")
  await writeFile(
    path.join(evidence, "result.json"),
    JSON.stringify(
      {
        passed: true,
        lifecyclePlugin: "caveman",
        lifecycleCommit: index.caveman.commit,
        originalInstallPreUpdateUninstall: true,
        lifecycleTaskIds: lifecycleTasks,
        servicePlugin: "agui_provider",
        serviceCommit: index.agui_provider.commit,
        startTaskId: startResult.taskId,
        originalApiStartedOriginalServer: true,
        beforeHealth,
        afterHealth,
        oldRunId: before.runId,
        newRunId: after.runId,
        survivedCoreStop: true,
        workerRestartRecovered: true,
        stopTaskId: stopped.taskId,
        desiredCleared: true,
        portClosed: true,
        modelRequests,
        originalApiSharedPersistentState: true,
        originalApiStartRestored: true,
        originalExtensionTaskId: extensionTask.taskId,
        originalSlashCommandAndPrompt: true,
        originalPerConversationMetrics: true,
        officialUninstallRemovedOwnRuntime: true,
        uninstallPreservedPluginData: true,
      },
      null,
      2
    )
  )
  passed = true
  console.log(
    "PASS: original lifecycle hooks, original AG-UI service, Worker restart and stop cleanup"
  )
} catch (error) {
  await writeFile(
    path.join(evidence, "failure.json"),
    JSON.stringify({ passed: false, error: String(error) }, null, 2)
  )
  throw error
} finally {
  model.closeAllConnections()
  if (model.listening) await new Promise<void>((resolve) => model.close(() => resolve()))
  for (const record of services) {
    await stop(record)
    await writeFile(path.join(evidence, record.name + ".log"), record.output)
  }
  if (pool) {
    await writeFile(
      path.join(evidence, "db-audit.json"),
      JSON.stringify(
        {
          tasks: (
            await pool.query(
              "SELECT id,status,error,result FROM tasks ORDER BY created_at"
            )
          ).rows,
          services: (
            await pool.query(
              "SELECT key,value FROM settings WHERE key LIKE 'plugins.agentZero.service.%'"
            )
          ).rows,
        },
        null,
        2
      )
    )
    const rows = (await pool.query("SELECT agent_id FROM workstation_control")).rows
    const { workstationVolume, displayVolume } = await import("@/lib/workstation")
    const names = (
      await docker([
        "ps",
        "-a",
        "--filter",
        `label=personal-agent.install=${process.env.INSTALL_ID}`,
        "--format",
        "{{.Names}}",
      ])
    ).stdout
      .toString()
      .trim()
      .split("\n")
      .filter(Boolean)
    if (names.length) await docker(["rm", "-f", "-v", ...names])
    for (const row of rows)
      for (const name of [workstationVolume(row.agent_id), displayVolume(row.agent_id)])
        if ((await dockerRaw(["volume", "inspect", name])).exitCode === 0)
          await docker(["volume", "rm", name])
  }
  await (await import("@/lib/durable")).closeDurableClient()
  await pool?.end()
  if ((await dockerRaw(["inspect", database])).exitCode === 0)
    await docker(["rm", "-f", "-v", database])
  await writeFile(
    path.join(evidence, "cleanup.json"),
    JSON.stringify({ passed, database, removed: true }, null, 2)
  )
}
