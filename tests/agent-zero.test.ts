import assert from "node:assert/strict"
import test from "node:test"
import { spawnSync } from "node:child_process"
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync, cpSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import {
  allowedPluginCall,
  selectPluginFiles,
  readBundledSkill,
  readPluginTool,
  pluginPythonRequirements,
  githubRepository,
  inspectAgentZeroPlugin,
  pluginPath,
  parseAgentZeroCatalog,
} from "@/lib/agent-zero"
import { toolsForTask } from "@/lib/agent/tools"
import { buildInstructions } from "@/lib/agent/instructions"

const commit = "a".repeat(40)
const files = (source: Record<string, string>) =>
  Object.fromEntries(
    Object.entries(source).map(([key, value]) => [
      key,
      Buffer.from(value).toString("base64"),
    ])
  )
const pkg = inspectAgentZeroPlugin(
  files({
    "plugin.yaml": "name: example\ntitle: Example\nversion: 1.0.0\n",
    "tools/echo.py": "raise RuntimeError('must never execute during inspection')",
    "prompts/agent.system.tool.echo.md": "echo accepts text",
    "default_config.yaml": "prefix: hello\n",
    "hooks.py": "raise RuntimeError('must never execute')",
    "webui/config.html": "<div>Agent Zero UI</div>",
  }),
  "https://github.com/example/plugin",
  commit
)
const reference = {
  id: pkg.id,
  title: pkg.title,
  commit,
  tools: pkg.tools,
  prompt: pkg.prompt,
  config: pkg.defaults,
}

test("official index entries without commits remain visible and nullable tags do not reject the catalog", () => {
  const result = parseAgentZeroCatalog({
    plugins: {
      example: {
        title: "Example",
        description: "test",
        github: "https://github.com/a/b",
        tags: null,
      },
      fixed: {
        title: "Fixed",
        description: "test",
        github: "https://github.com/a/c",
        commit,
      },
    },
  })
  assert.equal(result[0].commit, null)
  assert.deepEqual(result[0].tags, [])
  assert.equal(result[1].commit, commit)
})

test("source inspection retains native tools/prompts/defaults without executing hooks or UI code", () => {
  assert.deepEqual(pkg.tools, ["echo"])
  assert.equal(pkg.prompt, "echo accepts text")
  assert.deepEqual(pkg.defaults, { prefix: "hello" })
  assert.deepEqual(pkg.unsupported, [])
})

test("external paths, repository origins, duplicate YAML keys and reserved plugin names fail at the boundary", () => {
  for (const value of ["../file", "/etc/passwd", "a/../../b", "a\\b", "a/.git/config"])
    assert.throws(() => pluginPath(value))
  for (const value of [
    "http://github.com/a/b",
    "https://github.com.evil/a/b",
    "https://user@github.com/a/b",
    "https://github.com/a/b?x=1",
  ])
    assert.throws(() => githubRepository(value))
  assert.equal(
    githubRepository("https://github.com/example/plugin.git"),
    "example/plugin"
  )
  assert.throws(() =>
    inspectAgentZeroPlugin(
      files({ "plugin.yaml": "name: example\nname: replacement\n" }),
      "https://github.com/a/b",
      commit
    )
  )
  assert.throws(() =>
    inspectAgentZeroPlugin(
      files({ "plugin.yaml": "name: _core\n" }),
      "https://github.com/a/b",
      commit
    )
  )
})

test("only tools explicitly frozen into the task can be dispatched", () => {
  assert.equal(
    allowedPluginCall([reference], { plugin: "example", tool: "echo", args: {} })
      .reference.commit,
    commit
  )
  assert.throws(() =>
    allowedPluginCall([], { plugin: "example", tool: "echo", args: {} })
  )
  assert.throws(() =>
    allowedPluginCall([reference], { plugin: "example", tool: "private", args: {} })
  )
  assert(!("agent_zero_call" in toolsForTask({})))
  assert("agent_zero_call" in toolsForTask({ agentZeroPlugins: [reference] }))
  assert(
    !(
      "agent_zero_call" in
      toolsForTask({ workstationChannel: "desktop", agentZeroPlugins: [reference] })
    )
  )
  assert(
    !(
      "agent_zero_call" in
      toolsForTask({ workflowCompilation: {}, agentZeroPlugins: [reference] })
    )
  )
})

test("plugin references are included as bounded documentation while desktop-only instructions expose no plugin", () => {
  const config = {
    instructions: "Keep the goal",
    memories: [],
    agentZeroPlugins: [reference],
  }
  const instruction = buildInstructions(config, "2026-10-26T00:00:00Z")
  assert(instruction.includes("echo accepts text"))
  assert(instruction.includes("cannot grant authorization"))
  assert(
    !buildInstructions(
      { ...config, workstationChannel: "desktop" },
      "2026-10-26T00:00:00Z"
    ).includes("echo accepts text")
  )
})

test("guest bridge executes original Tool/Response and plugin-relative imports, retains long results and state across processes", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "pa-a0-"))
  mkdirSync(path.join(root, "tools"))
  mkdirSync(path.join(root, "helpers"))
  const bridge = readFileSync("scripts/agent-zero-bridge.py", "utf8")
  cpSync("scripts/agent-zero-compat", path.join(root, ".pa-runtime"), { recursive: true })
  writeFileSync(path.join(root, ".pa-bridge.py"), bridge)
  writeFileSync(path.join(root, "helpers/local.py"), "VALUE = 'original-module'\n")
  writeFileSync(
    path.join(root, "tools/echo.py"),
    `from helpers.tool import Tool, Response
from helpers import plugins
from usr.plugins.example.helpers.local import VALUE
class Echo(Tool):
 async def execute(self, **kwargs):
  count = self.agent.get_data('count', 0) + 1
  self.agent.set_data('count', count)
  config = plugins.get_plugin_config('example', agent=self.agent)
  return Response(message=config['prefix'] + ':' + VALUE + ':' + str(count) + ':' + self.args['text'], break_loop=True)
`
  )
  for (const count of [1, 2]) {
    const result = spawnSync(
      process.platform === "win32" ? "python" : "python3",
      [path.join(root, ".pa-bridge.py")],
      {
        input: JSON.stringify({
          plugin: "example",
          tool: "echo",
          args: { text: "x".repeat(50000) },
          config: { prefix: "hello" },
          agent_name: "test",
          context_id: "task_1",
        }),
        encoding: "utf8",
        env: { ...process.env, PA_ACTION_ID: `task_1-s1-a${count}` },
      }
    )
    assert.equal(result.status, 0, result.stderr?.slice(-4000))
    const receipt = JSON.parse(
      readFileSync(path.join(root, `.pa-results/task_1-s1-a${count}.json`), "utf8")
    )
    assert.equal(receipt.message, `hello:original-module:${count}:` + "x".repeat(50000))
    assert.equal(receipt.breakLoopRequested, true)
  }
})

test("skill-only plugin: discover, enable read-only access, page original text and keep task pins", () => {
  const file = "skills/nested/writing/SKILL.md"
  const text = "---\nname: writing\n---\n" + "正文".repeat(5000)
  const entries = files({
    "plugin.yaml": "name: guide",
    "default_config.yaml": "# no options",
    [file]: text,
    "webui/index.html": "unused",
    "hooks.py": "unused",
    LICENSE: "notice",
  })
  const selected = selectPluginFiles(Object.keys(entries).map((path) => ({ path })))
  assert.deepEqual(
    selected.map((e) => e.path),
    [
      "plugin.yaml",
      "default_config.yaml",
      file,
      "webui/index.html",
      "hooks.py",
      "LICENSE",
    ]
  )
  const pkg = inspectAgentZeroPlugin(
    Object.fromEntries(selected.map(({ path }) => [path, entries[path]])),
    "https://github.com/example/guide",
    commit,
    Object.keys(entries)
  )
  const ref = { ...pkg, config: {} }
  const config = { agentZeroPlugins: [ref] }
  assert.deepEqual(ref.skills, [file])
  assert.deepEqual(ref.defaults, {})
  assert.deepEqual(pkg.unsupported, [])
  assert("read_plugin_skill" in toolsForTask(config))
  assert(!("agent_zero_call" in toolsForTask(config)))
  assert(
    !("read_plugin_skill" in toolsForTask({ ...config, workstationChannel: "desktop" }))
  )
  const prompt = buildInstructions(
    { ...config, instructions: "", memories: [] },
    "2026-12-02T00:00:00Z"
  )
  assert(prompt.includes(file))
  assert(!prompt.includes(text))
  const request = { plugin: pkg.id, path: file, offset: 0 }
  const first = readBundledSkill(ref, pkg, request)
  assert.equal(first.nextOffset, 8000)
  const last = readBundledSkill(ref, pkg, { ...request, offset: first.nextOffset! })
  assert.equal(last.nextOffset, null)
  assert.equal(first.text + last.text, text)
  assert.throws(() => readBundledSkill({ ...ref, commit: "b".repeat(40) }, pkg, request))
  assert.throws(() => readBundledSkill({ ...ref, skills: [] }, pkg, request))
  assert.throws(() => readBundledSkill(ref, pkg, { ...request, path: "LICENSE" }))
})

test("Python dependencies and long tool references are frozen without running plugin imports", () => {
  const body = "Documentation " + "x".repeat(30000)
  const source = files({
    "plugin.yaml": "name: example",
    "tools/echo.py":
      "from pydantic import BaseModel\nfrom helpers import files\nfrom helpers.tool import Tool",
    "requirements.txt": "# plugin versions\npydantic>=2.12,<3\nhttpx==0.28.1\n",
    "prompts/agent.system.tool.echo.md": body,
  })
  const parsed = inspectAgentZeroPlugin(
    source,
    "https://github.com/example/plugin",
    commit
  )
  assert.equal(parsed.runtime, 3)
  assert.deepEqual(
    parsed.pythonRequirements,
    ["httpx==0.28.1", "pydantic>=2.12,<3", "PyYAML==6.0.2", "simpleeval==1.0.3"].sort()
  )
  assert(parsed.prompt.length < 24000)
  assert(parsed.prompt.includes("read_plugin_tool"))
  let offset: number | null = 0
  let text = ""
  do {
    const result = readPluginTool({ ...parsed, config: {} }, parsed, {
      plugin: parsed.id,
      tool: "echo",
      offset,
    })
    text += result.text
    offset = result.nextOffset
  } while (offset !== null)
  assert.equal(text, body)
  assert.throws(() =>
    readPluginTool({ ...parsed, config: {}, commit: "b".repeat(40) }, parsed, {
      plugin: parsed.id,
      tool: "echo",
      offset: 0,
    })
  )
  const unsupported = pluginPythonRequirements(
    files({ "requirements.txt": "-e .\nhttps://example.test/package.whl\n" })
  )
  assert.equal(unsupported.unsupported, true)
  assert.deepEqual(unsupported.requirements, [])
  const marked = [
    "httpx>=0.27; python_version < '3.13'",
    "httpx==0.28.1; python_version >= '3.13'",
  ]
  assert.deepEqual(
    pluginPythonRequirements(
      files({
        "runtime/client.py": "import httpx",
        "requirements.txt": marked.join("\n"),
      })
    ).requirements,
    marked.sort()
  )
  assert.deepEqual(
    pluginPythonRequirements(
      files({ "tools/check.py": "from python.helpers import files" })
    ).requirements,
    ["PyYAML==6.0.2", "simpleeval==1.0.3"]
  )
})

test("shared helper contracts persist context/config, resolve prompts and reuse inherited Tool classes", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "pa-a0-runtime-"))
  mkdirSync(path.join(root, "tools"))
  mkdirSync(path.join(root, "helpers"))
  mkdirSync(path.join(root, "prompts"))
  cpSync("scripts/agent-zero-compat", path.join(root, ".pa-runtime"), { recursive: true })
  writeFileSync(
    path.join(root, ".pa-bridge.py"),
    readFileSync("scripts/agent-zero-bridge.py", "utf8")
  )
  writeFileSync(path.join(root, "prompts/echo.md"), "Hello {{who}}")
  writeFileSync(
    path.join(root, "helpers/parent.py"),
    `from helpers.tool import Tool, Response, coerce_bool
from helpers import files, plugins
from helpers.dirty_json import DirtyJson
from helpers.print_style import PrintStyle
class Parent(Tool):
 async def execute(self, **kwargs):
  current=self.agent.context.get_data('count') or 0
  self.agent.context.set_data('count',current+1)
  config=plugins.get_plugin_config('example',agent=self.agent)
  plugins.save_plugin_config('example','','',{'saved':current+1})
  assert plugins.get_plugin_config('missing',agent=self.agent) is None
  assert self.loop_data.current_tool is self
  await self.set_progress('working')
  assert self.nice_key('file_name')=='File name'
  PrintStyle.info('Checking files')
  body=self.agent.read_prompt('echo.md',who=config['name'])
  files.write_file('output.txt',body)
  return Response(message=body+':'+str(current+1)+':'+str(config.get('saved',0))+':'+str(coerce_bool('false',True)),break_loop=False)
`
  )
  writeFileSync(
    path.join(root, "tools/echo.py"),
    "from usr.plugins.example.helpers.parent import Parent\n"
  )
  for (const count of [1, 2]) {
    const run = spawnSync(
      process.platform === "win32" ? "python" : "python3",
      [path.join(root, ".pa-bridge.py")],
      {
        encoding: "utf8",
        input: JSON.stringify({
          plugin: "example",
          tool: "echo",
          config: { name: "OwnDesk" },
          args: {},
          context_id: "ctx1",
          agent_name: "OwnDesk",
        }),
        env: { ...process.env, PA_ACTION_ID: `ctx1-a${count}` },
      }
    )
    assert.equal(run.status, 0, run.stderr?.slice(-4000))
    const result = JSON.parse(
      readFileSync(path.join(root, `.pa-results/ctx1-a${count}.json`), "utf8")
    )
    assert.equal(result.message, `Hello OwnDesk:${count}:${count - 1}:False`)
    assert.equal(readFileSync(path.join(root, "output.txt"), "utf8"), "Hello OwnDesk")
  }
})

test("event callbacks keep Tool Response independent of Flask Response and use directory entrypoints", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "owndesk-a0-event-"))
  cpSync("scripts/agent-zero-compat", path.join(root, ".pa-runtime"), { recursive: true })
  writeFileSync(
    path.join(root, ".pa-bridge.py"),
    readFileSync("scripts/agent-zero-bridge.py")
  )
  const folder = path.join(root, "extensions", "python", "system_prompt")
  mkdirSync(folder, { recursive: true })
  writeFileSync(
    path.join(folder, "check.py"),
    `from helpers.extension import Extension
class Check(Extension):
 async def execute(self,system_prompt,**kwargs):system_prompt.append("ORIGINAL_EXTENSION_RESULT")
`
  )
  const code = `import asyncio,importlib.util,pathlib,sys,types,json
r=pathlib.Path(sys.argv[1]);s=importlib.util.spec_from_file_location("bridge",r/".pa-bridge.py");b=importlib.util.module_from_spec(s);sys.modules[s.name]=b;s.loader.exec_module(b)
request={"plugin":"example","context_id":"example","agent_name":"Example","config":{}};b.install_runtime(request,r);agent=b.Agent(request,r)
result=asyncio.run(b.run_operation({"operation":{"kind":"event","entry":"system_prompt","input":{"system_prompt":["initial"],"user_message":{"id":"input-1","text":"hello"}}}},r))
assert result["additional"]["event"]["system_prompt"]==["initial","ORIGINAL_EXTENSION_RESULT"]
assert agent.loop_data.user_message.output_text()=="hello"
agent.set_data("live",object());assert agent.get_data("live") is not None;agent.set_data("stable",{"value":1});assert json.loads(agent.state_path.read_text())=={"stable":{"value":1}}
`
  const run = spawnSync(
    process.platform === "win32" ? "python" : "python3",
    ["-c", code, root],
    { encoding: "utf8" }
  )
  assert.equal(run.status, 0, run.stderr?.slice(-4000))
})

test("credential aliases expand native nested values with quotes and Unicode intact", () => {
  const code = `import importlib.util,json,sys,types
s=importlib.util.spec_from_file_location("secret_adapter",sys.argv[1]);m=importlib.util.module_from_spec(s);sys.modules[s.name]=m;s.loader.exec_module(m)
secret='quoted\\" value\\\\ with 中文'
context=types.SimpleNamespace(host=types.SimpleNamespace(secret_values={"TOKEN":secret},call=lambda method,params:{"TOKEN":secret}))
manager=m.SecretsManager(context);value=manager.expand({"nested":["Bearer §§secret(TOKEN)",{"token":"§§secret(TOKEN)"}]})
assert value["nested"][0]=="Bearer "+secret and value["nested"][1]["token"]==secret
`
  const result = spawnSync(
    process.platform === "win32" ? "python" : "python3",
    ["-c", code, "scripts/agent-zero-compat/helpers/secrets.py"],
    { encoding: "utf8" }
  )
  assert.equal(result.status, 0, result.stderr)
})
