import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises"
import path from "node:path"
import { docker, dockerRaw } from "@/lib/docker"
import { inspectAgentZeroPlugin, type AgentZeroPluginReference } from "@/lib/agent-zero"
import { prepareAgentZeroPackage, agentZeroShellInput } from "@/worker/agent-zero"

// Original plugin source checkouts; tests run in one disposable Linux workstation.
const cache = process.env.A0_PLUGIN_SOURCE_DIR
if (!cache)
  throw new Error(
    "Set A0_PLUGIN_SOURCE_DIR to the downloaded official plugin index/source cache"
  )
const evidence = path.resolve(
  process.env.A0_EVIDENCE_DIR ?? "data/experiments/agent-zero-runtime"
)
await mkdir(evidence, { recursive: true })
const index = JSON.parse(await readFile(path.join(cache, "index.json"), "utf8")).plugins
const container = `owndesk-a0-runtime-${randomUUID().slice(0, 8)}`
const image = process.env.A0_TEST_IMAGE ?? "owndesk-workstation:0.7.0"
const parserCache = process.env.A0_PARSER_CACHE_DIR
const results: { plugin: string; commit: string; operation: string; receipt: unknown }[] =
  []
const pins: Record<string, AgentZeroPluginReference> = {}
let actionNo = 0

async function sourceFiles(
  directory: string,
  base = directory,
  out: Record<string, string> = {}
) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if ([".git", ".done", "node_modules", "__pycache__"].includes(entry.name)) continue
    const file = path.join(directory, entry.name)
    if (entry.isDirectory()) await sourceFiles(file, base, out)
    else if (entry.isFile())
      out[path.relative(base, file).replaceAll("\\", "/")] = (
        await readFile(file)
      ).toString("base64")
  }
  return out
}

async function call(
  plugin: string,
  tool: string,
  args: Record<string, unknown>,
  method?: string
) {
  const reference = pins[plugin]
  const action = `operation-${actionNo++}`
  const input = agentZeroShellInput(
    reference,
    { plugin, tool, args, ...(method ? { method } : {}) },
    {
      id: "plugin-validation",
      configSnapshot: {
        model: "fixture/plugin",
        instructions: "",
        memories: [],
        runtime: "agent",
        name: "OwnDesk",
      },
    }
  )
  const execution = await dockerRaw(
    ["exec", "-e", `PA_ACTION_ID=${action}`, container, "bash", "-c", input.command],
    { timeoutMs: 660000 }
  )
  await writeFile(
    path.join(evidence, action + ".log"),
    execution.stderr + execution.stdout.toString()
  )
  assert.equal(execution.exitCode, 0, execution.stderr.slice(-3000))
  const file = await docker([
    "exec",
    container,
    "cat",
    `/home/agent/.local/share/personal-agent/agent-zero/${plugin}/${reference.commit}/.pa-results/${action}.json`,
  ])
  const receipt = JSON.parse(file.stdout.toString())
  assert.notEqual(receipt.ok, false, receipt.message)
  results.push({
    plugin,
    commit: reference.commit,
    operation: tool + (method ? ":" + method : ""),
    receipt,
  })
  return receipt
}

let failure: string | undefined
try {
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
    "--entrypoint",
    "sleep",
    image,
    "infinity",
  ])
  // Two standard CLI programs needed by the unmodified rg plugin.
  await docker(
    [
      "exec",
      container,
      "bash",
      "-c",
      "sudo apt-get update -qq && sudo apt-get install -y ripgrep tree",
    ],
    { timeoutMs: 180000 }
  )
  for (const plugin of ["rg", "todo_list", "caveman", "tree_sitter", "archify"]) {
    const source = path.join(cache, "src", plugin)
    assert.equal(
      (await readFile(path.join(source, ".done"), "utf8")).trim(),
      index[plugin].commit
    )
    const pkg = inspectAgentZeroPlugin(
      await sourceFiles(source),
      index[plugin].github,
      index[plugin].commit
    )
    const reference: AgentZeroPluginReference = {
      id: pkg.id,
      commit: pkg.commit,
      title: pkg.title,
      tools: pkg.tools,
      prompt: pkg.prompt,
      config: pkg.defaults,
      runtime: 2,
      pythonRequirements: pkg.pythonRequirements,
    }
    pins[plugin] = reference
    await prepareAgentZeroPackage(container, pkg)
  }
  await docker([
    "exec",
    container,
    "bash",
    "-c",
    "mkdir -p /home/agent/sample /home/agent/code; printf 'needle original plugin\n' > /home/agent/sample/readme.txt; printf 'def add(a, b):\n    return a + b\n' > /home/agent/code/example.py",
  ])
  const found = await call("rg", "rg", { pattern: "needle", path: "/home/agent/sample" })
  assert(found.message.includes("needle original plugin"))
  const created = JSON.parse(
    (
      await call("todo_list", "todo_create_task", {
        title: "OwnDesk original plugin validation",
      })
    ).message
  )
  const listed = JSON.parse(
    (
      await call("todo_list", "todo_get_tasks", {
        search: "OwnDesk original plugin validation",
      })
    ).message
  )
  assert.equal(listed.count, 1)
  assert.equal(listed.tasks[0].id, created.task.id)
  pins.caveman.config = {
    ...pins.caveman.config,
    headroom: {
      ...(pins.caveman.config.headroom as object),
      enabled: true,
      ccr_enabled: false,
      stats_enabled: false,
      mode: "safe",
    },
  }
  const verbose = "Alpha   beta\n\n\n\nGamma   delta. ".repeat(40)
  const compressed = await call("caveman", "compress_text", {
    action: "compress",
    text: verbose,
  })
  const compression = JSON.parse(compressed.message.split("```json")[1].split("```")[0])
  assert(compression.saved_tokens > 0, compressed.message.slice(0, 1000))
  assert(compression.text.length < verbose.length)
  if (parserCache) {
    await docker([
      "exec",
      container,
      "mkdir",
      "-p",
      "/home/agent/.cache/tree-sitter-language-pack",
    ])
    await docker([
      "cp",
      path.resolve(parserCache) + path.sep + ".",
      container + ":/home/agent/.cache/tree-sitter-language-pack",
    ])
    await docker([
      "exec",
      "-u",
      "root",
      container,
      "bash",
      "-c",
      "chown -R agent:agent /home/agent/.cache/tree-sitter-language-pack && chmod -R u=rwX,go= /home/agent/.cache/tree-sitter-language-pack",
    ])
  }
  // Two first-use calls must share one prepared environment without racing venv/pip.
  const symbolResponses = await Promise.all(
    [0, 1].map(() =>
      call(
        "tree_sitter",
        "tree_sitter",
        { path: "/home/agent/code/example.py", root_path: "/home/agent/code" },
        "symbols"
      )
    )
  )
  for (const response of symbolResponses) {
    const symbols = JSON.parse(response.message)
    assert(
      symbols.definitions.some(
        (definition: { name: string }) => definition.name === "add"
      ),
      JSON.stringify(symbols)
    )
  }
  const diagram = JSON.parse(
    await readFile(
      path.join(
        cache,
        "src/archify/runtime/archify/examples/agent-tool-call.workflow.json"
      ),
      "utf8"
    )
  )
  const rendered = JSON.parse(
    (
      await call("archify", "archify_diagram", {
        type: "workflow",
        diagram,
        open_canvas: false,
      })
    ).message
  )
  assert.equal(rendered.ok, true, JSON.stringify(rendered))
  const html = await docker(["exec", container, "cat", rendered.html])
  assert(html.stdout.toString().includes("<svg"))
  assert(html.stdout.toString().includes("Agent Tool Call Workflow"))
  await writeFile(path.join(evidence, "workflow.html"), html.stdout)
  // Dependency receipts must survive a workstation restart with network access removed.
  const environmentRoot = `/home/agent/.local/share/personal-agent/agent-zero/tree_sitter/${pins.tree_sitter.commit}/.pa-python`
  const before = await docker([
    "exec",
    container,
    "python3",
    "-c",
    `import json,pathlib; p=pathlib.Path('${environmentRoot}');print(json.dumps([(str(f),f.stat().st_mtime_ns,f.read_text()) for f in p.glob('*/ready.json')]))`,
  ])
  assert(JSON.parse(before.stdout.toString()).length === 1)
  // After preparation, network access is removed. The same pinned environment must keep working.
  await docker(["network", "disconnect", "bridge", container])
  await docker(["restart", container])
  const indexed = JSON.parse(
    (await call("tree_sitter", "tree_sitter", { root_path: "/home/agent/code" }, "index"))
      .message
  )
  assert.equal(indexed.failed_files, 0, JSON.stringify(indexed))
  assert.deepEqual(indexed.errors, [])
  assert.equal(indexed.file_count, 1, JSON.stringify(indexed))
  assert.equal(indexed.definition_count, 1, JSON.stringify(indexed))
  const matches = JSON.parse(
    (
      await call(
        "tree_sitter",
        "tree_sitter",
        { root_path: "/home/agent/code", query: "add" },
        "search"
      )
    ).message
  )
  assert.equal(matches.matches.length, 1, JSON.stringify(matches))
  assert.equal(matches.matches[0].name, "add")
  assert.equal(matches.matches[0].path, "example.py")
  const after = await docker([
    "exec",
    container,
    "python3",
    "-c",
    `import json,pathlib; p=pathlib.Path('${environmentRoot}');print(json.dumps([(str(f),f.stat().st_mtime_ns,f.read_text()) for f in p.glob('*/ready.json')]))`,
  ])
  assert.equal(after.stdout.toString(), before.stdout.toString())

  const invalid = inspectAgentZeroPlugin(
    {
      "plugin.yaml": Buffer.from("name: prepare_failure").toString("base64"),
      "tools/check.py": Buffer.from(
        "from pathlib import Path\nPath('/home/agent/unexpected-effect').write_text('imported')"
      ).toString("base64"),
      "requirements.txt": Buffer.from("owndesk-nonexistent-dependency==0").toString(
        "base64"
      ),
    },
    "https://github.com/example/prepare-failure",
    "a".repeat(40)
  )
  await prepareAgentZeroPackage(container, invalid)
  const invalidReference = { ...invalid, config: {} }
  const rejectedInput = agentZeroShellInput(
    invalidReference,
    { plugin: invalid.id, tool: "check", args: {} },
    {
      id: "preparation-reject",
      configSnapshot: {
        model: "fixture/plugin",
        memories: [],
        instructions: "",
        runtime: "agent",
      },
    }
  )
  const reject = await docker(
    [
      "exec",
      "-e",
      "PIP_NO_INDEX=1",
      "-e",
      "PA_ACTION_ID=preparation-reject",
      container,
      "bash",
      "-c",
      rejectedInput.command,
    ],
    { timeoutMs: 60000 }
  )
  await writeFile(
    path.join(evidence, "preparation-reject.log"),
    reject.stderr + reject.stdout.toString()
  )
  const rejectReceipt = JSON.parse(
    (
      await docker([
        "exec",
        container,
        "cat",
        `/home/agent/.local/share/personal-agent/agent-zero/${invalid.id}/${invalid.commit}/.pa-results/preparation-reject.json`,
      ])
    ).stdout.toString()
  )
  assert.equal(rejectReceipt.ok, false)
  assert.equal(rejectReceipt.rejectedBeforeEffect, true)
  assert.equal(rejectReceipt.phase, "prepare")
  assert.equal(
    (await dockerRaw(["exec", container, "test", "-e", "/home/agent/unexpected-effect"]))
      .exitCode,
    1
  )
  await writeFile(
    path.join(evidence, "preparation-rejected.json"),
    JSON.stringify(rejectReceipt, null, 2)
  )
  await writeFile(
    path.join(evidence, "result.json"),
    JSON.stringify(
      {
        passed: true,
        image,
        cloudModelRequests: 0,
        htmlBytes: html.stdout.length,
        offlineReuse: true,
        concurrentPreparation: true,
        restarted: true,
        preparationFailureBlockedImport: true,
        parserAssetsPrefetched: !!parserCache,
        results,
      },
      null,
      2
    )
  )
  console.log(
    JSON.stringify({
      passed: true,
      plugins: Object.keys(pins).length,
      operations: results.length,
      htmlBytes: html.stdout.length,
      offlineReuse: true,
    })
  )
} catch (error) {
  failure = String(error)
  await writeFile(
    path.join(evidence, "failure.json"),
    JSON.stringify({ passed: false, failure, results }, null, 2)
  )
  throw error
} finally {
  const state = await dockerRaw(["inspect", container], { maxOutputBytes: 100000 })
  if (state.exitCode === 0) await docker(["rm", "-f", "-v", container])
  await writeFile(
    path.join(evidence, "cleanup.json"),
    JSON.stringify(
      {
        container,
        removed: (await dockerRaw(["inspect", container])).exitCode !== 0,
        failure,
      },
      null,
      2
    )
  )
}
