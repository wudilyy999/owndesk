import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { spawn } from "node:child_process"
import { once } from "node:events"
import { createServer } from "node:http"
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises"
import path from "node:path"
import { setTimeout as delay } from "node:timers/promises"
import { docker, dockerRaw } from "@/lib/docker"

const serviceMode =
  process.argv.includes("--service") || process.argv.includes("--checkpoint")
if (serviceMode) {
  const { db, pool } = await import("@/db")
  const { tasks } = await import("@/db/schema")
  const { eq } = await import("drizzle-orm")
  const { servePluginHost, handlePluginHostRequest } =
    await import("@/worker/agent-zero-host")
  const [task] = await db
    .select()
    .from(tasks)
    .where(eq(tasks.id, process.env.A0_TASK_ID!))
  const reference = task.configSnapshot.agentZeroPlugins![0]
  if (process.argv.includes("--checkpoint")) {
    const initialFile = `/home/agent/.local/share/personal-agent/agent-zero/${reference.id}/${reference.commit}/.pa-host/${task.id}-s1-a1/1.request.json`
    for (;;) {
      const got = await dockerRaw(["exec", process.env.A0_CONTAINER!, "cat", initialFile])
      if (got.exitCode === 0) {
        const response = await handlePluginHostRequest(
          task,
          1,
          1,
          reference,
          JSON.parse(got.stdout.toString()),
          new AbortController().signal
        )
        await docker(
          [
            "exec",
            "-i",
            process.env.A0_CONTAINER!,
            "python3",
            "-c",
            `import sys,pathlib;f=pathlib.Path(${JSON.stringify(initialFile.replace("request", "response"))});f.write_text(sys.stdin.read())`,
          ],
          { input: JSON.stringify(response) }
        )
        break
      }
      await delay(100)
    }

    const file = `/home/agent/.local/share/personal-agent/agent-zero/${reference.id}/${reference.commit}/.pa-host/${task.id}-s1-a1/2.request.json`
    for (;;) {
      const got = await dockerRaw(["exec", process.env.A0_CONTAINER!, "cat", file])
      if (got.exitCode === 0) {
        const response = await handlePluginHostRequest(
          task,
          1,
          1,
          reference,
          JSON.parse(got.stdout.toString()),
          new AbortController().signal
        )
        assert.equal(response?.ok, true, JSON.stringify(response))
        console.log("CHECKPOINT: model response committed before guest reply")
        await new Promise<void>(() => {
          setInterval(() => {}, 10000)
        })
      }
      await delay(100)
    }
  }
  const stopped = new AbortController()
  process.on("SIGTERM", () => stopped.abort())
  process.on("SIGINT", () => stopped.abort())
  try {
    await servePluginHost(task, 1, 1, reference, stopped.signal, process.env.A0_CONTAINER)
  } catch (error) {
    if (!stopped.signal.aborted) throw error
  } finally {
    await pool.end()
  }
  process.exit(0)
}

const evidence = path.resolve(
  process.env.A0_EVIDENCE_DIR ?? "data/experiments/agent-zero-host"
)
const cache = process.env.A0_PLUGIN_SOURCE_DIR
assert(cache, "Set A0_PLUGIN_SOURCE_DIR to the fixed official source cache")
await mkdir(evidence, { recursive: true })
const postfix = randomUUID().slice(0, 8)
const database = `owndesk-a0-host-pg-${postfix}`
const container = `owndesk-a0-host-${postfix}`
const services: { child: ReturnType<typeof spawn>; name: string; output: string }[] = []
let calls = 0
let slow = false
let slowStarted: (() => void) | undefined
let holdChild = false
let childStarted: (() => void) | undefined
let releaseChildReply: (() => void) | undefined
let guidedRequestObserved = false
let lastUtilityMessages: { role: string; content: string }[] = []

const text =
  "# Synthetic summary\nThe synthetic meeting chose a weekly report and a 3-day follow-up."
const model = createServer((request, response) => {
  void (async () => {
    assert.equal(request.url, "/v1/chat/completions")
    let raw = ""
    for await (const part of request) raw += part
    const body = JSON.parse(raw)
    assert.equal(body.model, "plugin-host-fixture")
    const isChild = !!body.tools?.length
    if (!isChild) lastUtilityMessages = body.messages
    calls++
    if (slow) {
      slowStarted?.()
      await delay(30000)
      if (response.destroyed) return
    }
    if (isChild) {
      if (JSON.stringify(body.messages).includes("GUIDANCE_RECEIVED_OWNDESK"))
        guidedRequestObserved = true
      if (holdChild) {
        holdChild = false
        childStarted?.()
        await new Promise<void>((resolve) => {
          releaseChildReply = resolve
          response.once("close", resolve)
        })
        if (response.destroyed) return
      }
      const wrote = body.messages.some(
        (message: { role: string; content?: string }) =>
          message.role === "tool" &&
          /child-proof[.]txt/.test(message.content ?? "") &&
          /"bytes":19/.test(message.content ?? "")
      )
      const tool = wrote ? "complete_task" : "fs_write"
      const args = wrote
        ? {
            summary: "Original child completed",
            files: [{ path: "/home/agent/child-proof.txt", mediaType: "text/plain" }],
          }
        : { path: "/home/agent/child-proof.txt", content: "child-proof-written" }
      response.writeHead(200, { "Content-Type": "application/json" }).end(
        JSON.stringify({
          id: `child-${calls}`,
          object: "chat.completion",
          created: 1,
          model: body.model,
          choices: [
            {
              index: 0,
              message: {
                role: "assistant",
                content: null,
                tool_calls: [
                  {
                    id: `call-${calls}`,
                    type: "function",
                    function: { name: tool, arguments: JSON.stringify(args) },
                  },
                ],
              },
              finish_reason: "tool_calls",
            },
          ],
          usage: { prompt_tokens: 100, completion_tokens: 20 },
        })
      )
      return
    }
    response.writeHead(200, { "Content-Type": "application/json" }).end(
      JSON.stringify({
        id: `fixture-${calls}`,
        object: "chat.completion",
        created: 1,
        model: body.model,
        choices: [
          {
            index: 0,
            message: { role: "assistant", content: text },
            finish_reason: "stop",
          },
        ],
        usage: { prompt_tokens: 100, completion_tokens: 20 },
      })
    )
  })().catch((error) => response.writeHead(500).end(String(error)))
})
const token = "public-plugin-workstation-fixture-token-0001"
let pool: import("pg").Pool | undefined
let passed = false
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
    "POSTGRES_DB=plugin_host",
    "-p",
    "127.0.0.1:18043:5432",
    "postgres:16.15-alpine",
  ])
  for (let i = 0; i < 100; i++) {
    if (
      (await dockerRaw(["exec", database, "pg_isready", "-U", "postgres"])).exitCode === 0
    )
      break
    await delay(100)
  }
  Object.assign(process.env, {
    DATABASE_URL: "postgresql://postgres:test@127.0.0.1:18043/plugin_host",
    APP_URL: "http://127.0.0.1:18044",
    BETTER_AUTH_SECRET: "public-plugin-host-test-secret-0000000001",
    MASTER_KEY: "0".repeat(64),
    INSTALL_ID: "00000000-0000-4000-8000-000000000000",
    CUSTOM_API_KEY: "public-plugin-fixture-key",
    CUSTOM_BASE_URL: "http://127.0.0.1:18044/v1",
  })
  const migrate = spawn(process.execPath, ["--import", "tsx", "scripts/migrate.ts"], {
    env: process.env,
  })
  let migration = ""
  migrate.stdout!.on("data", (value) => (migration += value))
  migrate.stderr!.on("data", (value) => (migration += value))
  await once(migrate, "exit")
  await writeFile(path.join(evidence, "migration.log"), migration)
  assert.equal(migrate.exitCode, 0, migration.slice(-4000))
  await new Promise<void>((resolve) => model.listen(18044, "127.0.0.1", resolve))
  if (process.env.A0_TEST_SUBAGENT === "1") {
    const child = spawn(process.execPath, ["--import", "tsx", "worker/main.ts"], {
      env: {
        ...process.env,
        WORKER_PORT: "18045",
        WORKER_HOST: "127.0.0.1",
        WORKSTATION_MEMORY_MB: "1024",
        WORKSTATION_CPUS: "1",
        WORKSTATION_IDLE_MINUTES: "0",
      },
    })
    const item = { child, name: "real-worker", output: "" }
    child.stdout!.on("data", (value) => (item.output += value))
    child.stderr!.on("data", (value) => (item.output += value))
    services.push(item)
    const deadline = Date.now() + 90000
    while (
      !item.output.includes("Worker ready") &&
      child.exitCode === null &&
      Date.now() < deadline
    )
      await delay(100)
    assert(item.output.includes("Worker ready"), item.output.slice(-4000))
  }
  const dbModule = await import("@/db")
  pool = dbModule.pool
  const { tasks } = await import("@/db/schema")
  const { encryptSecret } = await import("@/lib/secrets")
  const { controller, workstationHealth } = await import("@/lib/workstation")
  const { inspectAgentZeroPlugin } = await import("@/lib/agent-zero")
  const { prepareAgentZeroPackage, agentZeroShellInput } =
    await import("@/worker/agent-zero")
  const { handlePluginHostRequest } = await import("@/worker/agent-zero-host")
  const { abortTaskActivity } = await import("@/worker/activity")
  const source = path.join(cache, "src/youtube_transcribe")
  async function sources(directory: string, out: Record<string, string> = {}) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      if ([".git", "__pycache__", ".done"].includes(entry.name)) continue
      const file = path.join(directory, entry.name)
      if (entry.isDirectory()) await sources(file, out)
      else if (entry.isFile())
        out[path.relative(source, file).replaceAll("\\", "/")] = (
          await readFile(file)
        ).toString("base64")
    }
    return out
  }
  const index = JSON.parse(await readFile(path.join(cache, "index.json"), "utf8")).plugins
    .youtube_transcribe
  const pkg = inspectAgentZeroPlugin(await sources(source), index.github, index.commit)
  assert.equal(pkg.runtime, 3)
  await pool.query("INSERT INTO settings(key,value,updated_at) VALUES($1,$2,now())", [
    `plugins.agentZero.package.${pkg.id}.${pkg.commit}`,
    JSON.stringify(pkg),
  ])
  const reference = { ...pkg, config: pkg.defaults }
  const taskId = randomUUID(),
    agentId = randomUUID()
  await pool.query(
    "INSERT INTO owners(id,user_id,time_zone,created_at) VALUES(1,'host-test','UTC',now())"
  )
  await pool.query(
    "INSERT INTO agents(id,name,role,glyph,model,created_at,updated_at) VALUES($1,'Test','Assistant','T','custom/plugin-host-fixture',now(),now())",
    [agentId]
  )
  await pool.query(
    "INSERT INTO settings(key,value,updated_at) VALUES('pricing.custom',$1,now())",
    [JSON.stringify({ "custom/plugin-host-fixture": { input: 1, output: 1 } })]
  )
  const [task] = await dbModule.db
    .insert(tasks)
    .values({
      id: taskId,
      ownerId: "host-test",
      agentId,
      source: "plugin-validation",
      requestKey: taskId,
      requestPayload: {
        agentId,
        goal: "Original plugin summary",
        completionContract: { requireHumanReview: false },
        budget: {},
      },
      goal: "Original plugin summary",
      status: "running",
      completionContract: { requireHumanReview: false },
      configSnapshot: {
        model: "custom/plugin-host-fixture",
        runtime: "agent",
        workstationAccess: "full",
        preauthorizedActions: true,
        instructions: "",
        memories: [],
        agentZeroPlugins: [reference],
      },
      budget: {},
      createdAt: new Date(),
      updatedAt: new Date(),
    })
    .returning()
  await docker([
    "run",
    "-d",
    "--name",
    container,
    "--memory",
    "768m",
    "--cpus",
    "1",
    "--pids-limit",
    "128",
    "-e",
    `PA_WORKSPACE_TOKEN=${token}`,
    "--entrypoint",
    "node",
    "owndesk-workstation:0.7.0",
    "/opt/owndesk-controller/server.mjs",
  ])
  await pool.query(
    "INSERT INTO workstation_control(agent_id,container_name,connection_secret,mode,epoch,updated_at) VALUES($1,$2,$3,'idle',0,now())",
    [agentId, container, encryptSecret(JSON.stringify({ token, password: "test" }))]
  )
  for (let i = 0; i < 100; i++) {
    if (
      (
        await dockerRaw([
          "exec",
          container,
          "curl",
          "-fsS",
          "http://127.0.0.1:6079/health",
        ])
      ).exitCode === 0
    )
      break
    await delay(100)
  }
  await controller(agentId, "/control", { epoch: 1, mode: "agent" })
  const health = await workstationHealth(agentId)
  await pool.query(
    "UPDATE workstation_control SET mode='agent',epoch=1,boot_id=$2,active_task_id=$3,active_segment=1 WHERE agent_id=$1",
    [agentId, health.bootId, taskId]
  )
  await prepareAgentZeroPackage(container, pkg)
  const input = agentZeroShellInput(
    reference,
    {
      plugin: pkg.id,
      tool: "youtube_summary",
      args: {
        transcript:
          "A synthetic meeting chose a weekly report. The follow-up is due in 3 days.",
        save_to_memory: process.env.A0_TEST_MEMORY === "1" ? "true" : "false",
      },
    },
    task
  )
  const execution = dockerRaw(
    [
      "exec",
      "-e",
      `PA_ACTION_ID=${taskId}-s1-a1`,
      container,
      "bash",
      "-c",
      input.command,
    ],
    { timeoutMs: 660000 }
  )
  function startService(name: string, checkpoint = false) {
    const child = spawn(
      process.execPath,
      [
        "--import",
        "tsx",
        "tests/agent-zero-host.ts",
        checkpoint ? "--checkpoint" : "--service",
      ],
      {
        env: { ...process.env, A0_TASK_ID: taskId, A0_CONTAINER: container },
      }
    )
    const item = { child, name, output: "" }
    child.stdout!.on("data", (value) => (item.output += value))
    child.stderr!.on("data", (value) => (item.output += value))
    services.push(item)
    return item
  }
  const first = startService("before-restart", true)
  const deadline = Date.now() + 180000
  while (
    !first.output.includes("CHECKPOINT") &&
    first.child.exitCode === null &&
    Date.now() < deadline
  )
    await delay(100)
  assert(first.output.includes("CHECKPOINT"), first.output.slice(-3000))
  assert.equal(calls, 1)
  first.child.kill("SIGKILL")
  await once(first.child, "exit")
  startService("after-restart")
  const done = await execution
  await writeFile(
    path.join(evidence, "original-summary.log"),
    done.stderr + done.stdout.toString()
  )
  assert.equal(done.exitCode, 0, done.stderr.slice(-4000))
  const root = `/home/agent/.local/share/personal-agent/agent-zero/${pkg.id}/${pkg.commit}`
  const receipt = JSON.parse(
    (
      await docker(["exec", container, "cat", `${root}/.pa-results/${taskId}-s1-a1.json`])
    ).stdout.toString()
  )
  assert(receipt.message.includes(text), receipt.message)
  const file = (
    await docker(["exec", container, "cat", `${root}/data/summary_YouTube Video.md`])
  ).stdout
  assert(file.toString().includes(text))
  assert.equal(calls, 1, "Restart must reuse the saved model response")
  const bill = (
    await pool.query(
      "SELECT status,cost_micros::text AS cost,usage FROM task_model_attempts WHERE task_id=$1",
      [taskId]
    )
  ).rows
  assert.equal(bill.length, 1)
  assert.equal(bill[0].status, "succeeded")
  assert.equal(bill[0].cost, "120")
  if (process.env.A0_TEST_MEMORY === "1") {
    const stored = (
      await pool.query("SELECT id,content FROM memories WHERE agent_id=$1", [agentId])
    ).rows
    assert.equal(stored.length, 1)
    assert(stored[0].content.includes(text))
    assert.equal(
      (
        await pool.query("SELECT origin FROM memory_changes WHERE memory_id=$1", [
          stored[0].id,
        ])
      ).rows[0].origin,
      "plugin:youtube_transcribe"
    )
    const originalRequest = JSON.parse(
      (
        await docker([
          "exec",
          container,
          "cat",
          `${root}/.pa-host/${taskId}-s1-a1/3.request.json`,
        ])
      ).stdout.toString()
    )
    const repeated = await handlePluginHostRequest(
      task,
      1,
      1,
      reference,
      originalRequest,
      new AbortController().signal
    )
    assert.equal(repeated?.ok, true)
    assert.equal(
      (
        await pool.query("SELECT count(*)::int AS n FROM memories WHERE agent_id=$1", [
          agentId,
        ])
      ).rows[0].n,
      1
    )
    const nextId = randomUUID()
    await dbModule.db
      .insert(tasks)
      .values({ ...task, id: nextId, requestKey: nextId, goal: "Cross-task memory read" })
      .returning()
    for (const item of services.filter((item) => item.name !== "real-worker")) {
      if (item.child.exitCode === null && item.child.signalCode === null) {
        item.child.kill("SIGTERM")
        await once(item.child, "exit")
      }
    }
    await pool.query(
      "UPDATE workstation_control SET active_task_id=$2 WHERE agent_id=$1",
      [agentId, nextId]
    )
    const child = spawn(
      process.execPath,
      ["--import", "tsx", "tests/agent-zero-host.ts", "--service"],
      { env: { ...process.env, A0_TASK_ID: nextId, A0_CONTAINER: container } }
    )
    const item = { child, name: "memory-followup", output: "" }
    child.stdout!.on("data", (value) => (item.output += value))
    child.stderr!.on("data", (value) => (item.output += value))
    services.push(item)
    const probe = `import asyncio,importlib.util,json,pathlib,sys
r=pathlib.Path(${JSON.stringify(root)})
s=importlib.util.spec_from_file_location("bridge",r/".pa-bridge.py");b=importlib.util.module_from_spec(s);sys.modules["bridge"]=b;s.loader.exec_module(b)
request=${JSON.stringify(JSON.stringify({ plugin: pkg.id, tool: "youtube_summary", args: {}, config: reference.config, context_id: nextId, agent_name: "Test", runtime: 3 }))}
request=json.loads(request);b.install_runtime(request,r);a=b.Agent(request,r)
from plugins._memory.helpers.memory import Memory,Document
async def check():
 m=await Memory.get(a)
 docs=await m.search_similarity_threshold("Synthetic summary",10,0.01,"source == 'youtube_summary'")
 assert len(docs)==1 and docs[0].metadata["id"]==${JSON.stringify(stored[0].id)}
 fresh=await m.insert_text("Synthetic follow-up original",{"source":"probe"})
 d=(await m.aget_by_ids([fresh]))[0];d.page_content="Synthetic follow-up updated";await m.update_documents([d])
 assert (await m.aget_by_ids([fresh]))[0].page_content=="Synthetic follow-up updated"
 await m.delete_documents_by_ids([fresh]);assert not await m.aget_by_ids([fresh])
 assert "Cross-task memory read" in a.concat_messages()
 print(json.dumps({"crossTask":True,"insertUpdateDelete":True,"history":True}))
asyncio.run(check())`
    const tested = await docker(
      [
        "exec",
        "-e",
        `PA_ACTION_ID=${nextId}-s1-a1`,
        container,
        "python3",
        "-c",
        `import pathlib,subprocess; root=pathlib.Path(${JSON.stringify(root)}); ready=list((root/'.pa-python').glob('*/ready.json')); assert len(ready)==1; p=ready[0].parent/'bin/python'; raise SystemExit(subprocess.run([str(p),'-c',${JSON.stringify(probe)}]).returncode)`,
      ],
      { timeoutMs: 120000 }
    )
    await writeFile(
      path.join(evidence, "memory-contract.log"),
      tested.stderr + tested.stdout.toString()
    )
    assert(JSON.parse(tested.stdout.toString()).crossTask)
    assert.equal(
      (
        await pool.query("SELECT count(*)::int AS n FROM memories WHERE agent_id=$1", [
          agentId,
        ])
      ).rows[0].n,
      1
    )
    await writeFile(
      path.join(evidence, "memory.json"),
      JSON.stringify(
        {
          passed: true,
          originalPluginWroteMemory: true,
          crossTaskRead: true,
          replayKeptOneRecord: true,
          metadataRetained: true,
          insertUpdateDelete: true,
          historyRead: true,
        },
        null,
        2
      )
    )
    await pool.query(
      "UPDATE workstation_control SET active_task_id=$2 WHERE agent_id=$1",
      [agentId, taskId]
    )
  }
  if (process.env.A0_TEST_SUBAGENT === "1") {
    const base = path.join(cache, "src/a0_superordinates")
    const originalSource = await (async function filesAt(
      directory: string,
      out: Record<string, string> = {}
    ) {
      for (const entry of await readdir(directory, { withFileTypes: true })) {
        if ([".git", "__pycache__", ".done"].includes(entry.name)) continue
        const file = path.join(directory, entry.name)
        if (entry.isDirectory()) await filesAt(file, out)
        else if (entry.isFile())
          out[path.relative(base, file).replaceAll("\\", "/")] = (
            await readFile(file)
          ).toString("base64")
      }
      return out
    })(base)
    const entry = JSON.parse(await readFile(path.join(cache, "index.json"), "utf8"))
      .plugins.a0_superordinates
    const childPackage = inspectAgentZeroPlugin(
      originalSource,
      entry.github,
      entry.commit
    )
    const childRef = { ...childPackage, config: childPackage.defaults }
    await pool.query("INSERT INTO settings(key,value,updated_at) VALUES($1,$2,now())", [
      `plugins.agentZero.package.${childPackage.id}.${childPackage.commit}`,
      JSON.stringify(childPackage),
    ])
    task.configSnapshot.agentZeroPlugins!.push(childRef)
    await pool.query("UPDATE tasks SET config_snapshot=$2 WHERE id=$1", [
      taskId,
      JSON.stringify(task.configSnapshot),
    ])
    await pool.query(
      "INSERT INTO settings(key,value,updated_at) VALUES('plugins.agentZero.registry',$1,now()) ON CONFLICT(key) DO UPDATE SET value=$1",
      [
        JSON.stringify([
          { ...pkg, config: pkg.defaults, enabled: true },
          { ...childPackage, config: childPackage.defaults, enabled: true },
        ]),
      ]
    )
    await prepareAgentZeroPackage(container, childPackage)
    async function originalCall(
      action: number,
      tool: string,
      args: Record<string, unknown>
    ) {
      const childInput = agentZeroShellInput(
        childRef,
        { plugin: childRef.id, tool, args },
        task
      )
      const { withPluginHost } = await import("@/worker/agent-zero-host")
      const done = await withPluginHost(task, 1, action, childRef, () =>
        dockerRaw(
          [
            "exec",
            "-e",
            `PA_ACTION_ID=${taskId}-s1-a${action}`,
            container,
            "bash",
            "-c",
            childInput.command,
          ],
          { timeoutMs: 120000 }
        )
      )
      await writeFile(
        path.join(evidence, `original-${tool}.log`),
        done.stderr + done.stdout.toString()
      )
      assert.equal(done.exitCode, 0, done.stderr.slice(-4000))
      return JSON.parse(
        (
          await docker([
            "exec",
            container,
            "cat",
            `/home/agent/.local/share/personal-agent/agent-zero/${childRef.id}/${childRef.commit}/.pa-results/${taskId}-s1-a${action}.json`,
          ])
        ).stdout.toString()
      )
    }
    holdChild = true
    const readyForGuide = new Promise<void>((resolve) => (childStarted = resolve))
    const spawned = await originalCall(10, "superordinate_spawn", {
      name: "Proof Child",
      profile: "default",
      message:
        "Create child-proof.txt containing child-proof-written, then deliver the file.",
    })
    const contextId = spawned.additional.superordinate_id
    assert(contextId)
    const { pluginContext } = await import("@/worker/agent-zero-context")
    const context = await pluginContext(task.ownerId, contextId)
    assert(context?.taskId)
    const childTaskId = context!.taskId!
    await Promise.race([
      readyForGuide,
      delay(180000).then(async () => {
        const state = (
          await pool!.query("SELECT status,error FROM tasks WHERE id=$1", [childTaskId])
        ).rows[0]
        throw new Error(
          "Child did not reach the model checkpoint for guidance: " +
            JSON.stringify(state)
        )
      }),
    ])
    const guided = await originalCall(20, "superordinate_message", {
      superordinate_id: contextId,
      message:
        "GUIDANCE_RECEIVED_OWNDESK: deliver exactly the same single child-proof.txt file.",
      Type: "Prompt",
      reply: "Info",
    })
    assert.equal(guided.additional.prompted_target, true, JSON.stringify(guided))
    assert.equal((await pluginContext(task.ownerId, contextId))!.taskId, context!.taskId)
    releaseChildReply!()
    const expires = Date.now() + 180000
    let childTask: import("@/db/schema").Task | undefined
    while (Date.now() < expires) {
      childTask = (
        await dbModule.db
          .select()
          .from(tasks)
          .where((await import("drizzle-orm")).eq(tasks.id, childTaskId))
      )[0]
      if (["completed", "failed", "needs_review"].includes(childTask.status)) break
      await delay(200)
    }
    assert.equal(
      childTask!.status,
      "completed",
      JSON.stringify({ status: childTask?.status, error: childTask?.error })
    )
    assert.equal(childTask!.configSnapshot.workstationAccess, "full")
    assert.deepEqual(childTask!.result!.notification, { send: false })
    assert.equal(childTask!.configSnapshot.preauthorizedActions, true)
    assert.equal(childTask!.configSnapshot.pluginParent?.taskId, taskId)
    const { workspaceRow } = await import("@/lib/workstation")
    const bytes = (
      await docker([
        "exec",
        (await workspaceRow(childTask!.agentId)).containerName,
        "cat",
        "/home/agent/child-proof.txt",
      ])
    ).stdout
    assert.equal(bytes.toString(), "child-proof-written")
    assert(
      guidedRequestObserved,
      "Running child must consume the original message supplement"
    )
    assert.equal(
      (
        await pool.query(
          "SELECT count(*)::int AS n FROM task_events WHERE task_id=$1 AND type='owner_supplement'",
          [childTaskId]
        )
      ).rows[0].n,
      1
    )
    const returned = (
      await pool.query(
        "SELECT payload FROM task_events WHERE task_id=$1 AND type='plugin_context_message' AND payload->>'content' LIKE '%Original child completed%'",
        [taskId]
      )
    ).rows
    assert(
      returned.length,
      "Original completion must route its reply back to the parent history"
    )
    const routeErrors = (
      await pool.query(
        "SELECT payload FROM task_events WHERE task_id=$1 AND type='plugin_host_result' AND payload->>'ok'='false'",
        [childTaskId]
      )
    ).rows
    assert.deepEqual(
      routeErrors,
      [],
      "Original child callbacks must complete without swallowed host errors"
    )
    const waitCode = `import asyncio,importlib.util,pathlib,json,sys
r=pathlib.Path(${JSON.stringify(`/home/agent/.local/share/personal-agent/agent-zero/${childRef.id}/${childRef.commit}`)})
s=importlib.util.spec_from_file_location("bridge",r/".pa-bridge.py");b=importlib.util.module_from_spec(s);sys.modules["bridge"]=b;s.loader.exec_module(b)
request=json.loads(${JSON.stringify(JSON.stringify({ plugin: childRef.id, tool: "superordinate_list", args: {}, config: childRef.config, context_id: taskId, agent_name: "Test", runtime: 3 }))});b.install_runtime(request,r);b.Agent(request,r)
ctx=b.AgentContext.get(${JSON.stringify(contextId)});result=asyncio.run(ctx.wait());assert "child-proof.txt" in result;print("ORIGINAL_CONTEXT_WAIT_COMPLETED")`
    const { withPluginHost } = await import("@/worker/agent-zero-host")
    const waited = await withPluginHost(task, 1, 40, childRef, () =>
      dockerRaw(
        [
          "exec",
          "-e",
          `PA_ACTION_ID=${taskId}-s1-a40`,
          container,
          "python3",
          "-c",
          waitCode,
        ],
        { timeoutMs: 60000 }
      )
    )
    assert.equal(waited.exitCode, 0, waited.stderr)
    assert(waited.stdout.toString().includes("ORIGINAL_CONTEXT_WAIT_COMPLETED"))
    await writeFile(
      path.join(evidence, "child-wait.log"),
      waited.stderr + waited.stdout.toString()
    )

    const listed = await originalCall(11, "superordinate_list", {})
    assert(listed.message.includes("Proof Child"), listed.message)
    const stopped = await originalCall(12, "superordinate_stop", {
      superordinate_id: contextId,
    })
    assert(stopped.message.includes("Proof Child"), stopped.message)
    const status = await handlePluginHostRequest(
      task,
      1,
      13,
      childRef,
      { number: 1, method: "context.status", params: { id: contextId } },
      new AbortController().signal
    )
    assert.equal(status?.ok, true)
    holdChild = true
    const readyForCancel = new Promise<void>((resolve) => (childStarted = resolve))
    const cancellable = await originalCall(41, "superordinate_spawn", {
      name: "Cancellation Child",
      message:
        "Create child-proof.txt containing child-proof-written, then deliver the file.",
    })
    const cancelContext = cancellable.additional.superordinate_id
    await Promise.race([
      readyForCancel,
      delay(180000).then(() => {
        throw new Error("Child did not reach the model checkpoint for cancellation")
      }),
    ])
    const cancellation = await originalCall(42, "superordinate_stop", {
      superordinate_id: cancelContext,
    })
    assert.equal(cancellation.additional.was_running, true, JSON.stringify(cancellation))
    const cancelTask = (await pluginContext(task.ownerId, cancelContext))!.taskId!
    const until = Date.now() + 90000
    let cancelState: string = ""
    while (Date.now() < until) {
      cancelState = (
        await pool.query("SELECT status FROM tasks WHERE id=$1", [cancelTask])
      ).rows[0].status
      if (cancelState === "cancelled") break
      await delay(100)
    }
    assert.equal(cancelState, "cancelled")
    assert.equal(
      (
        await pool.query(
          "SELECT count(*)::int AS n FROM task_actions WHERE task_id=$1 AND kind='fs_write'",
          [cancelTask]
        )
      ).rows[0].n,
      0
    )
    releaseChildReply?.()
    const familyRootId = randomUUID(),
      familyChildId = randomUUID(),
      familyGrandchildId = randomUUID()
    await dbModule.db.insert(tasks).values([
      { ...task, id: familyRootId, requestKey: familyRootId, status: "queued" },
      {
        ...task,
        id: familyChildId,
        requestKey: familyChildId,
        status: "queued",
        configSnapshot: {
          ...task.configSnapshot,
          pluginParent: { taskId: familyRootId, rootTaskId: familyRootId },
        },
      },
      {
        ...task,
        id: familyGrandchildId,
        requestKey: familyGrandchildId,
        status: "queued",
        configSnapshot: {
          ...task.configSnapshot,
          pluginParent: { taskId: familyChildId, rootTaskId: familyRootId },
        },
      },
    ])
    await pool.query(
      "CREATE FUNCTION a0_cancel_failure() RETURNS trigger LANGUAGE plpgsql AS $a0$ BEGIN IF NEW.id='" +
        familyGrandchildId +
        "' AND NEW.cancel_requested_at IS NOT NULL THEN RAISE EXCEPTION 'synthetic cancellation failure'; END IF; RETURN NEW; END $a0$"
    )
    await pool.query(
      "CREATE TRIGGER a0_cancel_failure BEFORE UPDATE ON tasks FOR EACH ROW EXECUTE FUNCTION a0_cancel_failure()"
    )
    const { requestCancellation } = await import("@/lib/task-control")
    try {
      await assert.rejects(
        requestCancellation(task.ownerId, familyRootId),
        /synthetic cancellation failure/
      )
      const unchanged = (
        await pool.query(
          "SELECT status,cancel_requested_at FROM tasks WHERE id=ANY($1::text[])",
          [[familyRootId, familyChildId, familyGrandchildId]]
        )
      ).rows
      assert(
        unchanged.every((item) => item.status === "queued" && !item.cancel_requested_at)
      )
    } finally {
      await pool.query("DROP TRIGGER a0_cancel_failure ON tasks")
      await pool.query("DROP FUNCTION a0_cancel_failure()")
    }
    await requestCancellation(task.ownerId, familyRootId)
    await requestCancellation(task.ownerId, familyRootId)
    const cancelledFamily = (
      await pool.query(
        "SELECT status,cancel_requested_at FROM tasks WHERE id=ANY($1::text[])",
        [[familyRootId, familyChildId, familyGrandchildId]]
      )
    ).rows
    assert(
      cancelledFamily.every(
        (item) => item.status === "cancelled" && item.cancel_requested_at
      )
    )
    assert.equal(
      (
        await pool.query(
          "SELECT count(*)::int AS n FROM task_events WHERE task_id=ANY($1::text[]) AND type='cancel_requested'",
          [[familyRootId, familyChildId, familyGrandchildId]]
        )
      ).rows[0].n,
      3
    )
    await writeFile(
      path.join(evidence, "subagents.json"),
      JSON.stringify(
        {
          passed: true,
          plugin: childRef.id,
          commit: childRef.commit,
          originalSpawnListStop: true,
          originalGuideConsumed: true,
          originalReplyReturnedToParent: true,
          waitReturnedArtifact: true,
          activeCancellation: true,
          cancelledChildTaskId: cancelTask,
          cancelledBeforeWrite: true,
          cancellationFamilyAtomic: true,
          cancellationFailureRolledBackEntireFamily: true,
          repeatedCancellationKeptOneEventPerTask: true,
          childTaskId,
          fullAccessInherited: true,
          childArtifactBytes: bytes.length,
          actualWorker: true,
        },
        null,
        2
      )
    )
  }
  if (process.env.A0_TEST_SECRETS === "1") {
    const base = path.join(cache, "src/youcom_search")
    const pluginFiles = await (async function filesAt(
      directory: string,
      out: Record<string, string> = {}
    ) {
      for (const entry of await readdir(directory, { withFileTypes: true })) {
        if ([".git", "__pycache__", ".done"].includes(entry.name)) continue
        const file = path.join(directory, entry.name)
        if (entry.isDirectory()) await filesAt(file, out)
        else if (entry.isFile())
          out[path.relative(base, file).replaceAll("\\", "/")] = (
            await readFile(file)
          ).toString("base64")
      }
      return out
    })(base)
    const item = JSON.parse(await readFile(path.join(cache, "index.json"), "utf8"))
      .plugins.youcom_search
    const credentialPackage = inspectAgentZeroPlugin(
      pluginFiles,
      item.github,
      item.commit
    )
    const { savePluginSecrets, readPluginSecrets } =
      await import("@/lib/agent-zero-secrets")
    const credential = "synthetic-only-plugin-credential-" + randomUUID()
    await savePluginSecrets(credentialPackage.id, { YDC_API_KEY: credential })
    const credentialRef = {
      ...credentialPackage,
      config: { ...credentialPackage.defaults, fallback_to_searxng: false },
      secretKeys: ["YDC_API_KEY"],
    }
    task.configSnapshot.agentZeroPlugins!.push(credentialRef)
    await pool.query("UPDATE tasks SET config_snapshot=$2 WHERE id=$1", [
      taskId,
      JSON.stringify(task.configSnapshot),
    ])
    await prepareAgentZeroPackage(container, credentialPackage)
    let searchCalls = 0
    const searchFixture = createServer((req, res) => {
      assert.equal(req.headers["x-api-key"], credential)
      assert.equal(
        new URL(req.url!, "http://fixture").searchParams.get("query"),
        "Synthetic plugin search"
      )
      searchCalls++
      res.writeHead(200, { "Content-Type": "application/json" }).end(
        JSON.stringify({
          results: {
            web: [
              {
                title: "Synthetic search result",
                url: "https://example.invalid/result",
                description: "Credential redaction: " + credential,
              },
            ],
          },
        })
      )
    })
    await new Promise<void>((resolve) => searchFixture.listen(18046, "0.0.0.0", resolve))
    try {
      const credentialRoot = `/home/agent/.local/share/personal-agent/agent-zero/${credentialRef.id}/${credentialRef.commit}`
      const probe = `import asyncio,importlib.util,json,pathlib,sys
r=pathlib.Path(${JSON.stringify(credentialRoot)})
s=importlib.util.spec_from_file_location("bridge",r/".pa-bridge.py");b=importlib.util.module_from_spec(s);sys.modules["bridge"]=b;s.loader.exec_module(b)
request=json.loads(${JSON.stringify(JSON.stringify({ plugin: credentialRef.id, tool: "youcom_search", args: { query: "Synthetic plugin search" }, config: credentialRef.config, context_id: taskId, agent_name: "Test", runtime: 3 }))})
b.install_runtime(request,r)
from usr.plugins.youcom_search.helpers import youcom_client
youcom_client.KEYED_URL="http://172.17.0.1:18046/search"
asyncio.run(b.run_tool(request,r))
a=b.AgentContext.current().agent0
from helpers.settings import get_settings,set_settings_delta
assert get_settings()["workdir_path"]=="/home/agent"
set_settings_delta({"timezone":"Asia/Shanghai","plugin_setting":"saved"})
assert get_settings()["plugin_setting"]=="saved"
from helpers.secrets import get_secrets_manager
secret=get_secrets_manager(a.context).load_secrets()["YDC_API_KEY"]
stream=b.RedactedStream(sys.stderr);stream.write(secret[:12]);stream.write(secret[12:]);stream.flush()
print("SETTINGS_AND_CREDENTIAL_CONTRACT_PASSED")`
      const { withPluginHost } = await import("@/worker/agent-zero-host")
      const done = await withPluginHost(task, 1, 21, credentialRef, () =>
        dockerRaw(
          [
            "exec",
            "-e",
            `PA_ACTION_ID=${taskId}-s1-a21`,
            container,
            "python3",
            "-c",
            `import pathlib,subprocess;root=pathlib.Path(${JSON.stringify(credentialRoot)});p=root/'.pa-bridge.py';request=${JSON.stringify(JSON.stringify({ plugin: credentialRef.id, tool: "youcom_search", args: {}, config: credentialRef.config, context_id: taskId, agent_name: "Test", runtime: 3, python_requirements: credentialRef.pythonRequirements }))};s=__import__('importlib.util',fromlist=['util']);spec=s.spec_from_file_location('prep',p);m=s.module_from_spec(spec);__import__('sys').modules['prep']=m;spec.loader.exec_module(m);v=m.prepare_python(__import__('json').loads(request),root);raise SystemExit(subprocess.run([str(v or __import__('sys').executable),'-c',${JSON.stringify(probe)}]).returncode)`,
          ],
          { timeoutMs: 660000 }
        )
      )
      await writeFile(
        path.join(evidence, "original-credential-search.log"),
        done.stderr + done.stdout.toString()
      )
      assert.equal(done.exitCode, 0, done.stderr.slice(-4000))
      assert(!done.stderr.includes(credential))
      const result = (
        await docker([
          "exec",
          container,
          "cat",
          `${credentialRoot}/.pa-results/${taskId}-s1-a21.json`,
        ])
      ).stdout.toString()
      assert(result.includes("Synthetic search result"))
      assert(!result.includes(credential))
      assert.equal(searchCalls, 1)
      const events = JSON.stringify(
        (await pool.query("SELECT payload FROM task_events WHERE task_id=$1", [taskId]))
          .rows
      )
      assert(!events.includes(credential))
      const storage = (
        await pool.query(
          "SELECT value FROM settings WHERE key LIKE 'plugins.agentZero.secret.%'"
        )
      ).rows
      assert(!JSON.stringify(storage).includes(credential))
      assert.equal(
        (await readPluginSecrets(credentialRef.id, ["YDC_API_KEY"])).YDC_API_KEY,
        credential
      )
      await savePluginSecrets(credentialRef.id, { YDC_API_KEY: null })
      assert.deepEqual(await readPluginSecrets(credentialRef.id, ["YDC_API_KEY"]), {})
      await writeFile(
        path.join(evidence, "credentials.json"),
        JSON.stringify(
          {
            passed: true,
            plugin: credentialRef.id,
            commit: credentialRef.commit,
            originalSearchHttpCalls: searchCalls,
            encryptedAtRest: true,
            hostSettingsReadWrite: true,
            outputAndReceiptsRedacted: true,
            splitStreamRedacted: true,
            credentialDelete: true,
            realExternalAccountRequests: 0,
          },
          null,
          2
        )
      )
    } finally {
      searchFixture.closeAllConnections()
      await new Promise<void>((resolve) => searchFixture.close(() => resolve()))
    }
  }
  if (process.env.A0_TEST_COMPACTION === "1") {
    await pool.query(
      "UPDATE tasks SET config_snapshot=config_snapshot || '{\"contextWindowTokens\":24576}'::jsonb WHERE id=$1",
      [taskId]
    )
    const messages = [
      { role: "system", content: "Continue the original synthetic activity." },
      ...Array.from({ length: 48 }, (_, index) => ({
        role: index % 2 ? "assistant" : "user",
        content: `Historical turn ${index}: ` + "previous context ".repeat(160),
      })),
      { role: "user", content: "Continue with the latest confirmed state." },
    ]
    const request = { number: 1, method: "model.call", params: { messages } }
    const beforeCalls = calls
    const result = await handlePluginHostRequest(
      task,
      1,
      60,
      reference,
      request,
      new AbortController().signal
    )
    assert.equal(result?.ok, true, JSON.stringify(result))
    assert(
      lastUtilityMessages.some(
        (message) =>
          message.role === "user" &&
          message.content.includes("Continue with the latest confirmed state.")
      )
    )
    const saved = (
      await pool.query(
        "SELECT result FROM task_model_decisions WHERE task_id=$1 AND segment_no=-1 AND result->'compaction'->>'pluginRequest' IS NOT NULL",
        [taskId]
      )
    ).rows
    assert(
      saved.length,
      "A long original plugin conversation must compact using the canonical summary plan"
    )
    const actualCalls = calls - beforeCalls
    assert.equal(actualCalls, saved.length + 1)
    const replayCalls = calls
    assert.deepEqual(
      await handlePluginHostRequest(
        task,
        1,
        60,
        reference,
        request,
        new AbortController().signal
      ),
      result
    )
    assert.equal(calls, replayCalls)
    await pool.query(
      "UPDATE tasks SET config_snapshot=config_snapshot-'contextWindowTokens' WHERE id=$1",
      [taskId]
    )
    await writeFile(
      path.join(evidence, "compaction.json"),
      JSON.stringify(
        {
          passed: true,
          summaryCalls: saved.length,
          totalModelCalls: actualCalls,
          originalGoalRetained: true,
          savedSummaryReused: true,
        },
        null,
        2
      )
    )
  }
  const callsBeforeIdentityCheck = calls
  // Same identity with changed params is rejected before another model call.
  await assert.rejects(
    handlePluginHostRequest(
      task,
      1,
      1,
      reference,
      {
        number: 2,
        method: "model.call",
        params: { system: "changed", message: "changed" },
      },
      new AbortController().signal
    ),
    /different parameters/
  )
  assert.equal(calls, callsBeforeIdentityCheck)
  const cancelledId = randomUUID()
  const [cancelled] = await dbModule.db
    .insert(tasks)
    .values({ ...task, id: cancelledId, requestKey: cancelledId })
    .returning()
  await pool.query("UPDATE workstation_control SET active_task_id=$2 WHERE agent_id=$1", [
    agentId,
    cancelledId,
  ])
  slow = true
  const began = new Promise<void>((resolve) => (slowStarted = resolve))
  const cancelling = handlePluginHostRequest(
    cancelled,
    1,
    1,
    reference,
    {
      number: 1,
      method: "model.call",
      params: { system: "Cancel test", message: "Synthetic input" },
    },
    new AbortController().signal
  )
  await began
  await pool.query("UPDATE tasks SET cancel_requested_at=now() WHERE id=$1", [
    cancelledId,
  ])
  abortTaskActivity(cancelledId)
  const cancellation = await cancelling
  assert.equal(cancellation?.ok, false)
  assert.equal(
    (
      await pool.query("SELECT status FROM task_model_attempts WHERE task_id=$1", [
        cancelledId,
      ])
    ).rows[0].status,
    "unknown"
  )
  await writeFile(
    path.join(evidence, "result.json"),
    JSON.stringify(
      {
        passed: true,
        taskId,
        plugin: pkg.id,
        commit: pkg.commit,
        handlerRestartPoint: "model response committed before guest reply",
        originalSummaryBytes: file.length,
        callsForOriginalSummary: 1,
        billedMicros: bill[0].cost,
        cancellationStoppedModel: true,
        changedInputRejected: true,
        cloudModelRequests: 0,
      },
      null,
      2
    )
  )
  passed = true
  console.log(
    "PASS: original summary, actual model ledger, host handling process restart without duplicate request, cancellation and input identity"
  )
} catch (error) {
  if (pool)
    await writeFile(
      path.join(evidence, "failure-db.json"),
      JSON.stringify(
        {
          tasks: (
            await pool.query(
              "SELECT id,source,status,error,active_segment FROM tasks ORDER BY created_at"
            )
          ).rows,
          actions: (
            await pool.query(
              "SELECT task_id,action_no,status,receipt FROM task_actions ORDER BY created_at"
            )
          ).rows,
          events: (
            await pool.query(
              "SELECT task_id,key,type,payload FROM task_events WHERE type IN ('plugin_host_result','plugin_extension_started') ORDER BY task_id,seq"
            )
          ).rows,
        },
        null,
        2
      )
    )
  await writeFile(
    path.join(evidence, "failure.json"),
    JSON.stringify({ passed: false, error: String(error) }, null, 2)
  )
  throw error
} finally {
  for (const item of [...services].sort(
    (a, b) => Number(a.name === "real-worker") - Number(b.name === "real-worker")
  )) {
    if (item.child.exitCode === null && item.child.signalCode === null) {
      item.child.kill("SIGTERM")
      await once(item.child, "exit")
    }
    await writeFile(path.join(evidence, item.name + ".log"), item.output)
  }
  model.closeAllConnections()
  await new Promise<void>((resolve) => model.close(() => resolve()))
  if (pool) {
    const workspaces = (
      await pool.query("SELECT container_name,agent_id FROM workstation_control")
    ).rows
    const { workstationName, viewerName, workstationVolume, displayVolume } =
      await import("@/lib/workstation")
    for (const row of workspaces) {
      const pluginNames = (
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
        ...pluginNames,
        workstationName(row.agent_id),
        viewerName(row.agent_id),
      ])
        if ((await dockerRaw(["inspect", name])).exitCode === 0) {
          const removal = await dockerRaw(["rm", "-f", "-v", name])
          if (
            removal.exitCode !== 0 &&
            !/removal of container .* is already in progress/.test(removal.stderr)
          )
            throw new Error(removal.stderr)
          for (
            let i = 0;
            i < 100 && (await dockerRaw(["inspect", name])).exitCode === 0;
            i++
          )
            await delay(100)
          assert.notEqual(
            (await dockerRaw(["inspect", name])).exitCode,
            0,
            `Container ${name} was not removed`
          )
        }
      for (const name of [workstationVolume(row.agent_id), displayVolume(row.agent_id)])
        if ((await dockerRaw(["volume", "inspect", name])).exitCode === 0)
          await docker(["volume", "rm", name])
    }
  }
  await (await import("@/lib/durable")).closeDurableClient()
  await pool?.end()
  for (const name of [container, database]) {
    if ((await dockerRaw(["inspect", name])).exitCode === 0)
      await docker(["rm", "-f", "-v", name])
  }
  await writeFile(
    path.join(evidence, "cleanup.json"),
    JSON.stringify({ passed, container, database, removed: true }, null, 2)
  )
}
