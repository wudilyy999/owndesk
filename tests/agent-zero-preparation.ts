import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises"
import path from "node:path"
import { docker, dockerRaw } from "@/lib/docker"
import { inspectAgentZeroPlugin } from "@/lib/agent-zero"
import { prepareAgentZeroPackage, agentZeroRoot } from "@/worker/agent-zero"

const cache = process.env.A0_PLUGIN_SOURCE_DIR!,
  evidence = path.resolve(
    process.env.A0_EVIDENCE_DIR ?? "data/experiments/agent-zero-preparation"
  )
assert(cache)
await mkdir(evidence, { recursive: true })
const index = JSON.parse(await readFile(path.join(cache, "index.json"), "utf8")).plugins
const container = `owndesk-a0-prepare-${randomUUID().slice(0, 8)}`
let passed = false
const selected = process.env.A0_PREPARATION_CASE ?? "all"
const report: Record<string, unknown> = { modelRequests: 0 }
async function files(
  directory: string,
  base = directory,
  out: Record<string, string> = {}
) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if ([".git", ".done", "__pycache__", "node_modules"].includes(entry.name)) continue
    const file = path.join(directory, entry.name)
    if (entry.isDirectory()) await files(file, base, out)
    else if (entry.isFile())
      out[path.relative(base, file).replaceAll("\\", "/")] = (
        await readFile(file)
      ).toString("base64")
  }
  return out
}
async function guest(name: string, code: string, timeoutMs = 660000) {
  const result = await dockerRaw(["exec", "-i", container, "python3"], {
    input: code,
    timeoutMs,
  })
  await writeFile(
    path.join(evidence, name + ".log"),
    result.stderr + result.stdout.toString()
  )
  assert.equal(result.exitCode, 0, result.stderr.slice(-5000))
  return result
}
try {
  await docker([
    "run",
    "-d",
    "--name",
    container,
    "--memory",
    "1024m",
    "--cpus",
    "1",
    "--pids-limit",
    "256",
    ...(process.env.A0_PREPARATION_PROXY
      ? [
          "-e",
          `HTTPS_PROXY=${process.env.A0_PREPARATION_PROXY}`,
          "-e",
          `HTTP_PROXY=${process.env.A0_PREPARATION_PROXY}`,
        ]
      : []),
    "--entrypoint",
    "sleep",
    "owndesk-workstation:0.7.0",
    "infinity",
  ])
  if (selected === "all" || selected === "data") {
    const prior = "3ccf6296c4f495d5ced6dd1ae1bf5178f565908a"
    const old = inspectAgentZeroPlugin(
      await files(path.join(cache, "versions/todo_list", prior)),
      index.todo_list.github,
      prior
    )
    const current = inspectAgentZeroPlugin(
      await files(path.join(cache, "src/todo_list")),
      index.todo_list.github,
      index.todo_list.commit
    )
    await prepareAgentZeroPackage(container, old)
    async function createTodo(pkg: typeof old, title: string) {
      const root = agentZeroRoot(pkg.id, pkg.commit)
      const output = await guest(
        "todo-" + pkg.commit.slice(0, 8),
        `import importlib.util,json,pathlib,sys
r=pathlib.Path(${JSON.stringify(root)})
s=importlib.util.spec_from_file_location("original_todos",r/"helpers/todos.py");m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
todo=m.create_task({"title":${JSON.stringify(title)}})
(r.parent/".pa-active.json").write_text(json.dumps({"commit":r.name}))
print(json.dumps({"id":todo["id"],"count":len(m.get_tasks())}))`
      )
      return JSON.parse(output.stdout.toString())
    }
    const first = await createTodo(old, "Before real plugin upgrade")
    await prepareAgentZeroPackage(container, current)
    const root = agentZeroRoot(current.id, current.commit)
    const before = await guest(
      "upgrade-read",
      `import json,pathlib
r=pathlib.Path(${JSON.stringify(root)});old=pathlib.Path(${JSON.stringify(agentZeroRoot(old.id, old.commit))})
a=json.loads((old/"data/todos.json").read_text());b=json.loads((r/"data/todos.json").read_text());assert a==b
migration=json.loads((r/".pa-migration.json").read_text());backup=pathlib.Path(migration["backup"])
manifest=json.loads((backup/"manifest.json").read_text());assert manifest["from"]==${JSON.stringify(prior)}
import hashlib
for item in manifest["files"]:
 data=(backup/item["path"]).read_bytes();assert len(data)==item["bytes"] and hashlib.blake2b(data).hexdigest()==item["digest"]
print(json.dumps({"originalId":next(iter(b)),"backupReadable":True,"backupFiles":len(manifest["files"])}))`
    )
    assert.equal(JSON.parse(before.stdout.toString()).originalId, first.id)
    const second = await createTodo(current, "After real plugin upgrade")
    assert.equal(second.count, 2)
    await prepareAgentZeroPackage(container, old)
    const rollback = await guest(
      "rollback-read",
      `import importlib.util,json,pathlib
r=pathlib.Path(${JSON.stringify(agentZeroRoot(old.id, old.commit))});s=importlib.util.spec_from_file_location("original",r/"helpers/todos.py");m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
items=m.get_tasks();assert len(items)==2;assert {i["id"] for i in items}=={${JSON.stringify(first.id)},${JSON.stringify(second.id)}}
print(json.dumps({"count":len(items),"bothOriginalIdsReadable":True}))`
    )
    assert.equal(JSON.parse(rollback.stdout.toString()).bothOriginalIdsReadable, true)
    Object.assign(report, {
      upgradePlugin: "todo_list",
      priorCommit: prior,
      currentCommit: current.commit,
      beforeTodoId: first.id,
      afterTodoId: second.id,
      backupReadable: true,
      oldVersionReadNewData: true,
      dataCountAfterRollback: 2,
    })
  }
  if (selected === "all" || selected === "python") {
    const desearch = inspectAgentZeroPlugin(
      await files(path.join(cache, "src/desearch")),
      index.desearch.github,
      index.desearch.commit
    )
    await prepareAgentZeroPackage(container, desearch)
    const prepared = await guest(
      "pyproject",
      `import pathlib,importlib.util,json,sys
r=pathlib.Path(${JSON.stringify(agentZeroRoot(desearch.id, desearch.commit))});s=importlib.util.spec_from_file_location("bridge",r/".pa-bridge.py");b=importlib.util.module_from_spec(s);sys.modules["bridge"]=b;s.loader.exec_module(b)
p=b.prepare_python({"python_requirements":[]},r);assert p
import subprocess
result=subprocess.run([str(p),"-c","import httpx,mcp,importlib.util,json;from importlib.metadata import version;print(json.dumps({'httpx':version('httpx'),'mcp':version('mcp')}))"],capture_output=True,text=True);assert result.returncode==0,result.stderr
print(result.stdout)`
    )
    const resolved = JSON.parse(prepared.stdout.toString())
    assert.equal(resolved.httpx, "0.28.1")
    assert.equal(resolved.mcp, "1.27.0")
    Object.assign(report, {
      pyprojectPlugin: "desearch",
      pyprojectCommit: desearch.commit,
      resolved,
    })
    const build = inspectAgentZeroPlugin(
      await files(path.join(cache, "src/neuro_core")),
      index.neuro_core.github,
      index.neuro_core.commit
    )
    await prepareAgentZeroPackage(container, build)
    const built = await guest(
      "pep-build",
      `import pathlib,importlib.util,sys,subprocess,json
r=pathlib.Path(${JSON.stringify(agentZeroRoot(build.id, build.commit))});s=importlib.util.spec_from_file_location("bridge",r/".pa-bridge.py");b=importlib.util.module_from_spec(s);sys.modules[s.name]=b;s.loader.exec_module(b);p=b.prepare_python({"python_requirements":[]},r)
out=subprocess.check_output([str(p),"-c","from importlib.metadata import version;print(version('neuro-core'))"],text=True);assert out.strip()=="1.1.0";print(json.dumps({"builtPackage":"neuro-core","version":out.strip()}))`
    )
    Object.assign(report, {
      pepBuildPlugin: "neuro_core",
      pepBuildCommit: build.commit,
      built: JSON.parse(built.stdout.toString()),
    })
  }
  if (selected === "all" || selected === "alternate") {
    const pkg = inspectAgentZeroPlugin(
      await files(path.join(cache, "src/sentrysearch")),
      index.sentrysearch.github,
      index.sentrysearch.commit
    )
    await prepareAgentZeroPackage(container, pkg)
    const result = await guest(
      "alternate-python",
      `import importlib.util,pathlib,sys,subprocess,json
r=pathlib.Path(${JSON.stringify(agentZeroRoot(pkg.id, pkg.commit))});s=importlib.util.spec_from_file_location("bridge",r/".pa-bridge.py");b=importlib.util.module_from_spec(s);sys.modules[s.name]=b;s.loader.exec_module(b)
p=b.prepare_python({"python_requirements":[]},r)
version=json.loads(subprocess.check_output([str(p),"-c","import sys,json;print(json.dumps(list(sys.version_info[:3])))"],text=True));assert version[:2]==[3,12]
output=subprocess.check_output([str(p.parent/"sentrysearch"),"--help"],text=True);assert "Usage:" in output and "index" in output
ready=list((r/".pa-python").glob("*/ready.json"));assert len(ready)==1
print(json.dumps({"python":version,"originalCliHelpRendered":True,"resolved":json.loads(ready[0].read_text())["resolved"]}))`,
      900000
    )
    Object.assign(report, {
      alternatePythonPlugin: pkg.id,
      alternatePythonCommit: pkg.commit,
      alternatePython: JSON.parse(result.stdout.toString()),
    })
  }
  if (selected === "all" || selected === "system") {
    // System program and resource acquisition through an original initializer.
    const playwright = inspectAgentZeroPlugin(
      await files(path.join(cache, "src/a0_playwright_cli")),
      index.a0_playwright_cli.github,
      index.a0_playwright_cli.commit
    )
    await prepareAgentZeroPackage(container, playwright)
    if (process.env.A0_BROWSER_ARCHIVE) {
      await docker([
        "cp",
        process.env.A0_BROWSER_ARCHIVE,
        `${container}:/tmp/original-browser.zip`,
      ])
      await guest(
        "downloaded-browser-resource",
        `import zipfile,pathlib,hashlib,json,os,pwd
archive=pathlib.Path("/tmp/original-browser.zip");data=archive.read_bytes();assert len(data)==208987836 and hashlib.md5(data).hexdigest()=="b87d3ee87bef61b7ba106c40da0e0283"
root=pathlib.Path("/home/agent/.cache/ms-playwright/chromium-1255");root.mkdir(parents=True,exist_ok=True)
with zipfile.ZipFile(archive) as z:
 for item in z.infolist():
  target=root/item.filename;assert target.resolve().is_relative_to(root)
  z.extract(item,root)
  if item.external_attr>>16:target.chmod(item.external_attr>>16)
print(json.dumps({"downloadedOfficialBytes":len(data),"upstreamMd5Verified":True,"binary":str(root/"chrome-linux64/chrome")}))`
      )
      report.browserResourceDownloadedAndVerified = true
      report.browserResourceDownloadMethod =
        "Official CDN byte ranges, full bytes and upstream Content-MD5 checked; original initializer discovers the downloaded executable"
    }
    const setup = await dockerRaw(
      [
        "exec",
        "-u",
        "root",
        "-e",
        "HOME=/home/agent",
        container,
        "python3",
        `${agentZeroRoot(playwright.id, playwright.commit)}/initialize.py`,
      ],
      { timeoutMs: 660000 }
    )
    await writeFile(
      path.join(evidence, "original-playwright-initialize.log"),
      setup.stderr + setup.stdout.toString()
    )
    assert.equal(setup.exitCode, 0, setup.stderr.slice(-4000))
    const command = await docker(
      [
        "exec",
        container,
        "bash",
        "-c",
        "playwright-cli --version && test -x /opt/google/chrome/chrome && /opt/google/chrome/chrome --version",
      ],
      { timeoutMs: 45000 }
    )
    await writeFile(
      path.join(evidence, "original-programs.log"),
      command.stdout + command.stderr
    )
    const config = (
      await docker([
        "exec",
        "-u",
        "root",
        container,
        "cat",
        "/home/agent/.playwright/cli.config.json",
      ])
    ).stdout.toString()
    const browserPath = JSON.parse(config).browsers.chromium.executablePath
    assert(browserPath.includes("chromium"))
    // Original helper can actually launch the newly prepared browser executable.
    const page = await dockerRaw(
      [
        "exec",
        "-u",
        "root",
        container,
        "/opt/google/chrome/chrome",
        "--headless=new",
        "--disable-gpu",
        "--dump-dom",
        "data:text/html,<title>Original plugin browser prepared</title><h1>Prepared</h1>",
      ],
      { timeoutMs: 45000 }
    )
    assert.equal(page.exitCode, 0)
    assert(page.stdout.toString().includes("Original plugin browser prepared"))
    Object.assign(report, {
      systemPlugin: "a0_playwright_cli",
      systemCommit: playwright.commit,
      originalInitializerSucceeded: true,
      downloadUsedConfiguredProxy: !!process.env.A0_PREPARATION_PROXY,
      browserBinary: browserPath,
      actualBrowserRendered: true,
    })
    if (process.env.A0_PREPARED_IMAGE) {
      await docker(["commit", container, process.env.A0_PREPARED_IMAGE], {
        timeoutMs: 120000,
      })
      report.preparedTestImage = process.env.A0_PREPARED_IMAGE
    }
  }
  await writeFile(
    path.join(evidence, "result.json"),
    JSON.stringify({ passed: true, ...report }, null, 2)
  )
  passed = true
  console.log(
    "PASS: original plugin data upgrade/rollback, pyproject and original system/browser preparation"
  )
} catch (error) {
  await writeFile(
    path.join(evidence, "failure.json"),
    JSON.stringify({ passed: false, error: String(error) }, null, 2)
  )
  throw error
} finally {
  if ((await dockerRaw(["inspect", container])).exitCode === 0)
    await docker(["rm", "-f", "-v", container])
  await writeFile(
    path.join(evidence, "cleanup.json"),
    JSON.stringify({ passed, container, removed: true }, null, 2)
  )
}
