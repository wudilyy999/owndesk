import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { spawn } from "node:child_process"
import { once } from "node:events"
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises"
import { setTimeout as delay } from "node:timers/promises"
import path from "node:path"
import { docker, dockerRaw } from "@/lib/docker"

const evidence = path.resolve(
  process.env.A0_EVIDENCE_DIR ?? "data/experiments/agent-zero-ui"
)
await mkdir(evidence, { recursive: true })
const cache = process.env.A0_PLUGIN_SOURCE_DIR!
assert(cache)
const database = `owndesk-a0-ui-pg-${randomUUID().slice(0, 8)}`
const services: { child: ReturnType<typeof spawn>; name: string; output: string }[] = []
let pool: import("pg").Pool | undefined
let browser: import("playwright").Browser | undefined
let passed = false
async function start(name: string, args: string[]) {
  const child = spawn(process.execPath, args, {
    env: process.env,
    detached: process.platform !== "win32",
  })
  const item = { child, name, output: "" }
  child.stdout!.on("data", (part) => (item.output += part))
  child.stderr!.on("data", (part) => (item.output += part))
  services.push(item)
  return item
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
    "POSTGRES_DB=plugin_ui",
    "-p",
    "127.0.0.1:18053:5432",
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
    DATABASE_URL: "postgresql://postgres:test@127.0.0.1:18053/plugin_ui",
    APP_URL: "http://127.0.0.1:18054",
    WORKER_PORT: "18055",
    WORKER_HOST: "127.0.0.1",
    WORKSTATION_MEMORY_MB: "1024",
    WORKSTATION_CPUS: "1",
    WORKSTATION_IDLE_MINUTES: "0",
    BETTER_AUTH_SECRET: "public-ui-fixture-owner-secret-0000000001",
    MASTER_KEY: "0".repeat(64),
    INSTALL_ID: "00000001-0000-4000-8000-000000000000",
    OWNER_EMAIL: "plugin-ui@example.invalid",
    OWNER_PASSWORD: "public-ui-fixture-password-0000001",
    ARTIFACT_DIR: path.join(evidence, "artifacts"),
    EVOLUTION_DIR: path.join(evidence, "evolution"),
  })
  const migrate = await start("migration", ["--import", "tsx", "scripts/migrate.ts"])
  await once(migrate.child, "exit")
  assert.equal(migrate.child.exitCode, 0, migrate.output)
  const owner = await start("owner", ["--import", "tsx", "scripts/owner.ts"])
  await once(owner.child, "exit")
  assert.equal(owner.child.exitCode, 0, owner.output)
  pool = (await import("@/db")).pool
  const agentId = (await pool.query("SELECT id FROM agents LIMIT 1")).rows[0].id
  await pool.query("UPDATE agents SET model='custom/no-model' WHERE id=$1", [agentId])
  const { inspectAgentZeroPlugin } = await import("@/lib/agent-zero")
  const entry = JSON.parse(await readFile(path.join(cache, "index.json"), "utf8")).plugins
    .todo_list
  const pkg = inspectAgentZeroPlugin(
    await sourceFiles(path.join(cache, "src/todo_list")),
    entry.github,
    entry.commit
  )
  await pool.query(
    "INSERT INTO settings(key,value,updated_at) VALUES($1,$2,now()),($3,$4,now())",
    [
      `plugins.agentZero.package.${pkg.id}.${pkg.commit}`,
      JSON.stringify(pkg),
      "plugins.agentZero.registry",
      JSON.stringify([{ ...pkg, config: pkg.defaults, enabled: true }]),
    ]
  )
  const previousCommit = "3ccf6296c4f495d5ced6dd1ae1bf5178f565908a"
  const previousPackage = inspectAgentZeroPlugin(
    await sourceFiles(path.join(cache, "versions/todo_list", previousCommit)),
    entry.github,
    previousCommit
  )
  const aguiEntry = JSON.parse(await readFile(path.join(cache, "index.json"), "utf8"))
    .plugins.agui_provider
  const aguiPackage = inspectAgentZeroPlugin(
    await sourceFiles(path.join(cache, "src/agui_provider")),
    aguiEntry.github,
    aguiEntry.commit
  )
  for (const item of [previousPackage, aguiPackage])
    await pool.query("INSERT INTO settings(key,value,updated_at) VALUES($1,$2,now())", [
      `plugins.agentZero.package.${item.id}.${item.commit}`,
      JSON.stringify(item),
    ])
  await pool.query("UPDATE settings SET value=$2 WHERE key=$1", [
    "plugins.agentZero.registry",
    JSON.stringify([
      { ...pkg, config: pkg.defaults, enabled: true },
      { ...aguiPackage, config: aguiPackage.defaults, enabled: true },
    ]),
  ])
  const worker = await start("worker", ["--import", "tsx", "worker/main.ts"])
  const web = await start("web", [
    "node_modules/next/dist/bin/next",
    ...(process.env.A0_UI_PRODUCTION === "1" ? ["start"] : ["dev", "--webpack"]),
    "--hostname",
    "127.0.0.1",
    "--port",
    "18054",
  ])
  const deadline = Date.now() + 120000
  while (Date.now() < deadline && !worker.output.includes("Worker ready"))
    await delay(100)
  assert(worker.output.includes("Worker ready"), worker.output.slice(-4000))
  while (Date.now() < deadline) {
    try {
      if ((await fetch(process.env.APP_URL + "/login")).ok) break
    } catch {}
    await delay(250)
  }
  assert.equal(
    (await fetch(process.env.APP_URL + "/login")).status,
    200,
    web.output.slice(-4000)
  )
  const { chromium } = await import("playwright")
  browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] })
  const page = await browser.newPage()
  const errors: string[] = []
  page.on("response", (response) => {
    if (response.url().includes("/api/plugins/") && response.status() >= 400)
      void response
        .text()
        .then((body) => console.error("PLUGIN_API_FAILURE", response.status(), body))
  })
  page.on("pageerror", (error) => errors.push(String(error)))
  const signed = await page.request.post(
    process.env.APP_URL + "/api/auth/sign-in/email",
    {
      headers: { Origin: process.env.APP_URL! },
      data: { email: process.env.OWNER_EMAIL, password: process.env.OWNER_PASSWORD },
    }
  )
  assert.equal(signed.status(), 200)
  const panelUrl = `${process.env.APP_URL}/plugins/${pkg.id}/webui/todo-modal.html?agentId=${agentId}&commit=${pkg.commit}`
  await page.goto(panelUrl)
  console.log("PANEL_LOADED")
  await page.getByRole("button", { name: "+ New", exact: true }).click()
  await page
    .locator('input[x-model="$store.todoListStore.formTitle"]')
    .fill("Original UI synthetic todo")
  await page.getByRole("button", { name: "Save", exact: true }).click()
  await page
    .locator(".todo-title")
    .filter({ hasText: "Original UI synthetic todo" })
    .waitFor({ timeout: 120000 })
  await page.locator('button[title="Edit"]').click()
  await page
    .locator('input[x-model="$store.todoListStore.formTitle"]')
    .fill("Original UI edited todo")
  await page.getByRole("button", { name: "Save", exact: true }).click()
  await page
    .locator(".todo-title")
    .filter({ hasText: "Original UI edited todo" })
    .waitFor({ timeout: 120000 })
  await page.locator(".todo-check").click()
  await page.waitForFunction(
    () => document.querySelector(".todo-stat-done")?.textContent === "1 done"
  )
  await page.screenshot({
    path: path.join(evidence, "original-panel.png"),
    fullPage: true,
  })
  page.once("dialog", (dialog) => dialog.accept())
  await page.locator('button[title="Delete"]').click()
  await page.getByText("No tasks found.", { exact: true }).waitFor({ timeout: 120000 })
  const api = `/api/plugins/todo_list/create_task?agentId=${agentId}&commit=${pkg.commit}`
  const requestId = randomUUID()
  const first = await page.request.post(process.env.APP_URL + api, {
    headers: { Origin: process.env.APP_URL!, "X-Plugin-Request-ID": requestId },
    data: { title: "Replay checked todo" },
  })
  assert.equal(first.status(), 200, await first.text())
  const again = await page.request.post(process.env.APP_URL + api, {
    headers: { Origin: process.env.APP_URL!, "X-Plugin-Request-ID": requestId },
    data: { title: "Replay checked todo" },
  })
  assert.deepEqual(await again.json(), await first.json())
  const list = await page.request.post(
    `${process.env.APP_URL}/api/plugins/todo_list/get_tasks?agentId=${agentId}`,
    { headers: { Origin: process.env.APP_URL! }, data: {} }
  )
  const actual = await list.json()
  assert.equal(actual.tasks.length, 1)
  const workspace = (
    await pool.query("SELECT container_name FROM workstation_control WHERE agent_id=$1", [
      agentId,
    ])
  ).rows[0].container_name
  const bytes = (
    await docker([
      "exec",
      workspace,
      "cat",
      `/home/agent/.local/share/personal-agent/agent-zero/todo_list/${pkg.commit}/data/todos.json`,
    ])
  ).stdout
  assert(JSON.parse(bytes.toString())[actual.tasks[0].id])
  async function installVersion(commit: string) {
    const requestId = randomUUID()
    const body = {
      agentId,
      repository: entry.github,
      ref: commit,
      expectedName: pkg.id,
      requestId,
    }
    const response = await page.request.post(
      `${process.env.APP_URL}/api/plugins/agent-zero`,
      { headers: { Origin: process.env.APP_URL! }, data: body, timeout: 180000 }
    )
    assert.equal(response.status(), 200, await response.text())
    assert.equal(
      (await response.json()).find((item: { id: string }) => item.id === pkg.id).commit,
      commit
    )
    const again = await page.request.post(
      `${process.env.APP_URL}/api/plugins/agent-zero`,
      { headers: { Origin: process.env.APP_URL! }, data: body, timeout: 180000 }
    )
    assert.equal(again.status(), 200, await again.text())
    return requestId
  }
  const downgradeRequest = await installVersion(previousCommit)
  const priorRead = await page.request.post(
    `${process.env.APP_URL}/api/plugins/todo_list/get_tasks?agentId=${agentId}&commit=${previousCommit}`,
    { headers: { Origin: process.env.APP_URL! }, data: {} }
  )
  assert.equal(priorRead.status(), 200, await priorRead.text())
  assert.equal((await priorRead.json()).tasks[0].id, actual.tasks[0].id)
  const upgradeRequest = await installVersion(pkg.commit)
  const currentRead = await page.request.post(
    `${process.env.APP_URL}/api/plugins/todo_list/get_tasks?agentId=${agentId}&commit=${pkg.commit}`,
    { headers: { Origin: process.env.APP_URL! }, data: {} }
  )
  assert.equal(currentRead.status(), 200, await currentRead.text())
  assert.equal((await currentRead.json()).tasks.length, 1)
  assert.equal((await currentRead.json()).tasks[0].id, actual.tasks[0].id)
  const backup = await docker([
    "exec",
    workspace,
    "python3",
    "-c",
    `import pathlib,json,hashlib
r=pathlib.Path("/home/agent/.local/share/personal-agent/agent-zero/todo_list/${pkg.commit}");migration=json.loads((r/".pa-migration.json").read_text());assert migration["status"]=="adopted";b=pathlib.Path(migration["backup"]);m=json.loads((b/"manifest.json").read_text())
for f in m["files"]:
 data=(b/f["path"]).read_bytes();assert len(data)==f["bytes"] and hashlib.blake2b(data).hexdigest()==f["digest"]
print(json.dumps({"backupReadable":True,"files":len(m["files"])}))`,
  ])
  assert(JSON.parse(backup.stdout.toString()).backupReadable)
  // Load the original config panel, save its credential through the native form, then verify host storage.
  await page.goto(
    `${process.env.APP_URL}/plugins/agui_provider/webui/config.html?agentId=${agentId}&commit=${aguiPackage.commit}`
  )
  await page
    .locator('input[x-model="$store.pluginSettings.settings.auth_token"]')
    .fill("public-ui-synthetic-token")
  await page.getByPlaceholder("8401", { exact: true }).fill("8410")
  await page.getByRole("button", { name: "Save settings", exact: true }).click()
  await page.getByRole("status").filter({ hasText: "Settings saved" }).waitFor()
  const registry = await page.request.get(`${process.env.APP_URL}/api/plugins/agent-zero`)
  const configured = (await registry.json()).find(
    (item: { id: string }) => item.id === "agui_provider"
  )
  assert.equal(configured.config.port, 8410)
  assert.equal(configured.config.auth_token, "§§secret(CONFIG_AUTH_TOKEN)")
  const encrypted = (
    await pool.query(
      "SELECT value FROM settings WHERE key='plugins.agentZero.secret.agui_provider.CONFIG_AUTH_TOKEN'"
    )
  ).rows[0].value
  assert(!encrypted.includes("public-ui-synthetic-token"))
  const { readPluginSecrets } = await import("@/lib/agent-zero-secrets")
  assert.equal(
    (await readPluginSecrets("agui_provider", ["CONFIG_AUTH_TOKEN"])).CONFIG_AUTH_TOKEN,
    "public-ui-synthetic-token"
  )
  const removal = await page.request.delete(
    `${process.env.APP_URL}/api/plugins/agent-zero`,
    {
      headers: { Origin: process.env.APP_URL! },
      data: { id: pkg.id, agentId, requestId: randomUUID() },
      timeout: 180000,
    }
  )
  assert.equal(removal.status(), 200, await removal.text())
  assert(!(await removal.json()).some((item: { id: string }) => item.id === pkg.id))
  assert.deepEqual(
    (
      await docker([
        "exec",
        workspace,
        "cat",
        `/home/agent/.local/share/personal-agent/agent-zero/todo_list/${pkg.commit}/data/todos.json`,
      ])
    ).stdout,
    bytes
  )
  const leftovers = (
    await docker([
      "ps",
      "-a",
      "--filter",
      "label=personal-agent.install=" + process.env.INSTALL_ID,
      "--filter",
      "label=personal-agent.plugin=todo_list",
      "--format",
      "{{.Names}}",
    ])
  ).stdout
    .toString()
    .trim()
  assert.equal(leftovers, "")
  assert.deepEqual(errors, [])
  assert.equal(
    (await pool.query("SELECT count(*)::int AS n FROM task_model_attempts")).rows[0].n,
    0
  )
  assert.equal((await pool.query("SELECT count(*)::int AS n FROM threads")).rows[0].n, 0)
  const completedOperations = (
    await pool.query(
      "SELECT count(*)::int AS n FROM tasks WHERE source='plugin_service' AND status='completed'"
    )
  ).rows[0].n
  assert(completedOperations > 0)
  assert.equal(
    (
      await pool.query(
        "SELECT count(*)::int AS n FROM tasks WHERE source='plugin_service' AND status<>'completed'"
      )
    ).rows[0].n,
    0
  )
  assert.equal(
    (
      await pool.query(
        "SELECT count(*)::int AS n FROM tasks WHERE source='plugin_service' AND status='completed' AND result->'notification'->>'send' IS DISTINCT FROM 'false'"
      )
    ).rows[0].n,
    0
  )
  // Exercise the real outbox collector after stopping its transport-owning Worker.
  worker.child.kill("SIGTERM")
  await once(worker.child, "exit")
  const ownerId = (await pool.query("SELECT user_id FROM owners LIMIT 1")).rows[0].user_id
  const { ensureTelegramConnection } = await import("@/lib/telegram/state")
  const { collectTelegramNotifications } = await import("@/lib/telegram/notifications")
  const connection = await ensureTelegramConnection(ownerId)
  await pool.query(
    "UPDATE telegram_connection SET user_id='fixture-user',chat_id='fixture-chat',paired_at=now()-interval '1 day' WHERE id=1"
  )
  await collectTelegramNotifications(connection.generation)
  assert.equal(
    (await pool.query("SELECT count(*)::int AS n FROM telegram_outbox")).rows[0].n,
    0
  )
  const notificationControlId = randomUUID()
  await pool.query(
    "INSERT INTO tasks(id,owner_id,agent_id,source,request_key,request_payload,goal,status,config_snapshot,budget,completion_contract,result,created_at,updated_at) VALUES($1,$2,$3,'notification-fixture',$1,'{}','Synthetic owner notification control','completed',$4,'{}','{}',$5,now(),now())",
    [
      notificationControlId,
      ownerId,
      agentId,
      JSON.stringify({
        runtime: "agent",
        model: "custom/no-model",
        instructions: "",
        memories: [],
      }),
      JSON.stringify({
        summary: "Synthetic notification positive control",
        validation: "outbox-fixture",
      }),
    ]
  )
  await collectTelegramNotifications(connection.generation)
  await collectTelegramNotifications(connection.generation)
  const notifications = (await pool.query("SELECT key,attempts FROM telegram_outbox"))
    .rows
  assert.equal(notifications.length, 1)
  assert.equal(notifications[0].key, "task:" + notificationControlId + ":completed")
  assert.equal(notifications[0].attempts, 0)
  await writeFile(
    path.join(evidence, "result.json"),
    JSON.stringify(
      {
        passed: true,
        plugin: pkg.id,
        commit: pkg.commit,
        originalAlpineUi: true,
        originalApiCreateEditCompleteDelete: true,
        apiReplayKeptOneRecord: true,
        actualTaskWorker: true,
        originalDataBytes: bytes.length,
        modelCalls: 0,
        browserErrors: errors,
        ordinaryConversationsCreated: 0,
        originalConfigPanelSaved: true,
        internalCompletedOperations: completedOperations,
        internalCompletionNotifications: 0,
        ordinaryNotificationQueuedOnce: true,
        notificationTransportAttempts: 0,
        syntheticNotificationControlTaskId: notificationControlId,
        credentialStoredEncrypted: true,
        officialInstallUpgradeRollbackFlow: true,
        downgradeRequest,
        upgradeRequest,
        originalTodoIdPreserved: actual.tasks[0].id,
        backupReadable: true,
        uninstallRemovedRuntimeAndPreservedBytes: true,
      },
      null,
      2
    )
  )
  passed = true
  console.log(
    "PASS: original Alpine panel, original APIs, real task Worker, files and request replay"
  )
} catch (error) {
  await writeFile(
    path.join(evidence, "failure.json"),
    JSON.stringify({ passed: false, error: String(error) }, null, 2)
  )
  throw error
} finally {
  await browser?.close()
  for (const item of services) {
    if (item.child.exitCode === null && item.child.signalCode === null) {
      if (process.platform !== "win32") process.kill(-item.child.pid!, "SIGTERM")
      else item.child.kill("SIGTERM")
      await once(item.child, "exit")
    }
    await writeFile(path.join(evidence, item.name + ".log"), item.output)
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
          actions: (
            await pool.query(
              "SELECT task_id,kind,status,receipt FROM task_actions ORDER BY created_at"
            )
          ).rows,
        },
        null,
        2
      )
    )
    const rows = (await pool.query("SELECT agent_id FROM workstation_control")).rows
    const { workstationName, viewerName, workstationVolume, displayVolume } =
      await import("@/lib/workstation")
    for (const row of rows) {
      const plugins = (
        await docker([
          "ps",
          "-a",
          "--filter",
          `label=personal-agent.install=${process.env.INSTALL_ID}`,
          "--filter",
          `label=personal-agent.agent=${row.agent_id}`,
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
      for (const name of [
        ...plugins,
        workstationName(row.agent_id),
        viewerName(row.agent_id),
      ])
        if ((await dockerRaw(["inspect", name])).exitCode === 0)
          await docker(["rm", "-f", "-v", name])
      for (const name of [workstationVolume(row.agent_id), displayVolume(row.agent_id)])
        if ((await dockerRaw(["volume", "inspect", name])).exitCode === 0)
          await docker(["volume", "rm", name])
    }
  }
  await (await import("@/lib/durable")).closeDurableClient()
  await pool?.end()
  if ((await dockerRaw(["inspect", database])).exitCode === 0)
    await docker(["rm", "-f", "-v", database])
  await writeFile(
    path.join(evidence, "cleanup.json"),
    JSON.stringify({ passed, removed: true, database }, null, 2)
  )
}
