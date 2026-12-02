import { z } from "zod"
import { parseDocument } from "yaml"

export const supportedPluginEvents = [
  "monologue_start",
  "system_prompt",
  "message_loop_result",
  "tool_execute_after",
  "process_chain_end",
] as const

export const pluginNameSchema = z.string().regex(/^[a-z][a-z0-9_]{0,63}$/)
const revisionSchema = z.string().regex(/^[a-f0-9]{40}$/)
export const pluginConfigSchema = z
  .record(z.string(), z.unknown())
  .refine(
    (value) => JSON.stringify(value).length <= 8000,
    "Plugin configuration exceeds 8,000 characters"
  )
const pythonRequirementSchema = z
  .string()
  .min(1)
  .max(400)
  .regex(
    /^[A-Za-z0-9][A-Za-z0-9._-]*(?:\[[A-Za-z0-9._,-]+\])?(?:\s*(?:===|~=|==|!=|<=|>=|<|>)\s*[A-Za-z0-9.*+!_-]+(?:\s*,\s*(?:===|~=|==|!=|<=|>=|<|>)\s*[A-Za-z0-9.*+!_-]+)*)?(?:\s*;\s*[A-Za-z0-9 _.'"=<>!()|&-]+)?$/,
    "Only standard PyPI package requirements are supported"
  )
const pythonRequirementsSchema = z.array(pythonRequirementSchema).max(128)

export const pluginReferenceSchema = z.object({
  id: pluginNameSchema,
  commit: revisionSchema,
  title: z.string(),
  skills: z.array(z.string()).optional(),
  tools: z.array(z.string()),
  runtime: z.union([z.literal(2), z.literal(3)]).optional(),
  pythonRequirements: pythonRequirementsSchema.optional(),
  secretKeys: z.array(z.string()).optional(),
  extensionPoints: z.array(z.string()).optional(),
  uiEntries: z.array(z.string()).optional(),
  hasHooks: z.boolean().optional(),
  hookMethods: z.array(z.string()).optional(),
  preparationEntries: z.array(z.string()).optional(),
  prompt: z.string(),
  config: pluginConfigSchema,
})
export type AgentZeroPluginReference = z.infer<typeof pluginReferenceSchema>
export const pluginPackageSchema = z.object({
  id: pluginNameSchema,
  title: z.string().min(1).max(200),
  description: z.string().max(4000),
  version: z.string().max(100),
  repository: z.string(),
  commit: revisionSchema,
  files: z.record(z.string(), z.string()),
  skills: z.array(z.string()).optional(),
  tools: z.array(z.string()),
  runtime: z.union([z.literal(2), z.literal(3)]).optional(),
  pythonRequirements: pythonRequirementsSchema.optional(),
  secretKeys: z.array(z.string()).optional(),
  extensionPoints: z.array(z.string()).optional(),
  uiEntries: z.array(z.string()).optional(),
  hasHooks: z.boolean().optional(),
  hookMethods: z.array(z.string()).optional(),
  preparationEntries: z.array(z.string()).optional(),
  prompt: z.string().max(24000),
  defaults: pluginConfigSchema,
  unsupported: z.array(z.string()),
})
export type AgentZeroPluginPackage = z.infer<typeof pluginPackageSchema>
export const pluginInstallationSchema = z.object({
  id: pluginNameSchema,
  commit: revisionSchema,
  repository: z.string(),
  title: z.string(),
  description: z.string(),
  version: z.string(),
  skills: z.array(z.string()).optional(),
  tools: z.array(z.string()),
  runtime: z.union([z.literal(2), z.literal(3)]).optional(),
  pythonRequirements: pythonRequirementsSchema.optional(),
  secretKeys: z.array(z.string()).optional(),
  extensionPoints: z.array(z.string()).optional(),
  uiEntries: z.array(z.string()).optional(),
  hasHooks: z.boolean().optional(),
  hookMethods: z.array(z.string()).optional(),
  preparationEntries: z.array(z.string()).optional(),
  unsupported: z.array(z.string()),
  enabled: z.boolean(),
  config: pluginConfigSchema,
})
export type AgentZeroPluginInstallation = z.infer<typeof pluginInstallationSchema>
export const pluginCallSchema = z.object({
  plugin: pluginNameSchema,
  tool: z.string().regex(/^[a-zA-Z][a-zA-Z0-9_]{0,100}$/),
  method: z.string().max(100).optional(),
  args: z.record(z.string(), z.unknown()),
})
export type AgentZeroPluginCall = z.infer<typeof pluginCallSchema>

export const pluginOperationSchema = z.object({
  plugin: pluginNameSchema,
  kind: z.enum([
    "api",
    "hook",
    "script",
    "service",
    "host",
    "prepare",
    "event",
    "install",
  ]),
  commit: revisionSchema.optional(),
  priorCommit: revisionSchema.optional(),
  entry: z.string().max(512),
  method: z
    .string()
    .regex(/^[A-Za-z][A-Za-z0-9_]*$/)
    .optional(),
  input: z.record(z.string(), z.unknown()).default({}),
  contextId: z
    .string()
    .regex(/^[A-Za-z0-9_-]+$/)
    .optional(),
  httpMethod: z.enum(["GET", "POST", "PUT", "PATCH", "DELETE"]).optional(),
  inputDigest: z.string().optional(),
})
export type PluginOperation = z.infer<typeof pluginOperationSchema>
export function validatePluginOperation(pkg: AgentZeroPluginPackage, raw: unknown) {
  const operation = pluginOperationSchema.parse(raw)
  const entry = pluginPath(operation.entry)
  if (operation.kind === "install") {
    if (
      operation.plugin !== pkg.id ||
      entry !== ".pa-install" ||
      operation.commit !== pkg.commit
    )
      throw new Error("Invalid pinned plugin installation")
    return operation
  }
  if (operation.kind === "event") {
    if (
      operation.plugin !== pkg.id ||
      !Object.keys(pkg.files).some(
        (name) => name.startsWith(`extensions/python/${entry}/`) && name.endsWith(".py")
      )
    )
      throw new Error("Event is not present in this pinned plugin")
    return operation
  }
  if (operation.kind === "prepare") {
    if (
      operation.plugin !== pkg.id ||
      !["requirements.txt", "pyproject.toml", ".pa-dependencies"].includes(entry) ||
      (entry !== ".pa-dependencies" && !Object.hasOwn(pkg.files, entry))
    )
      throw new Error("No packaged dependency manifest")
    return operation
  }
  if (operation.kind === "host") {
    if (operation.plugin !== pkg.id || entry !== ".pa-host-request")
      throw new Error("Invalid internal plugin service request")
    return operation
  }
  if (operation.plugin !== pkg.id || !Object.hasOwn(pkg.files, entry))
    throw new Error("Operation is not in the pinned plugin package")
  if (
    operation.kind === "api" &&
    !/^api\/(?:[A-Za-z0-9_]+\/)*[A-Za-z0-9_]+[.]py$/.test(entry)
  )
    throw new Error("Invalid plugin API entrypoint")
  if (
    operation.kind === "hook" &&
    (entry !== "hooks.py" ||
      !["install", "pre_update", "post_update", "uninstall"].includes(
        operation.method ?? ""
      ))
  )
    throw new Error("Invalid plugin lifecycle hook")
  if (operation.kind === "script" && !entry.endsWith(".py") && !entry.endsWith(".sh"))
    throw new Error("Plugin preparation must use a packaged Python or Shell script")
  if (
    operation.kind === "service" &&
    (!["start", "stop", "status"].includes(operation.method ?? "") ||
      (!entry.endsWith(".py") && !entry.endsWith(".sh")))
  )
    throw new Error("Invalid packaged background service")
  return operation
}

export function parseAgentZeroCatalog(source: unknown) {
  const catalog = z
    .object({
      plugins: z.record(
        z.string(),
        z.object({
          title: z.string(),
          description: z.string(),
          github: z.string(),
          commit: revisionSchema.nullish(),
          tags: z.array(z.string()).nullish(),
        })
      ),
    })
    .parse(source)
  return Object.entries(catalog.plugins).map(([id, value]) => ({
    id,
    title: value.title,
    description: value.description,
    repository: value.github,
    commit: value.commit ?? null,
    tags: value.tags ?? [],
  }))
}

export function githubRepository(input: string) {
  const match = /^https:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)\/?$/.exec(
    input
  )
  if (!match || [match[1], match[2]].some((part) => part === "." || part === ".."))
    throw new Error(
      "Use a public GitHub repository URL without credentials or query parameters"
    )
  return `${match[1]}/${match[2].replace(/\.git$/, "")}`
}

export function pluginPath(input: string) {
  if (
    !input ||
    input.startsWith("/") ||
    input.includes("\\") ||
    input.includes("\0") ||
    input
      .split("/")
      .some((part) => !part || part === "." || part === ".." || part === ".git")
  )
    throw new Error(`Invalid plugin file path: ${input}`)
  return input
}

function yamlObject(source: string, allowEmpty = false) {
  const doc = parseDocument(source, { uniqueKeys: true })
  if (doc.errors.length) throw new Error(doc.errors[0].message)
  if (allowEmpty && doc.contents === null) return {}
  return z.record(z.string(), z.unknown()).parse(doc.toJS({ maxAliasCount: 20 }))
}

export const pluginFileLimit = 500
export const pluginByteLimit = 8 * 1024 * 1024
const skillFile = /^skills\/(?:[^/]+\/)*SKILL\.md$/
export const pluginSkillRequest = z.object({
  plugin: pluginNameSchema,
  path: z.string().max(512),
  offset: z.number().int().nonnegative().default(0),
})

export const pluginToolRequest = pluginSkillRequest
  .omit({ path: true })
  .extend({ tool: pluginCallSchema.shape.tool })

export function readPluginTool(
  reference: AgentZeroPluginReference,
  pkg: AgentZeroPluginPackage,
  request: z.infer<typeof pluginToolRequest>
) {
  if (
    reference.id !== request.plugin ||
    pkg.id !== reference.id ||
    pkg.commit !== reference.commit ||
    !reference.tools.includes(request.tool)
  )
    throw new Error("Tool is not in this task's frozen plugin catalog")
  const path = `prompts/agent.system.tool.${request.tool}.md`
  if (!Object.hasOwn(pkg.files, path))
    return {
      tool: request.tool,
      text: "This plugin did not ship a tool reference file",
      nextOffset: null,
      referenceOnly: true,
    }
  const text = Buffer.from(pkg.files[path], "base64").toString("utf8")
  const end = Math.min(text.length, request.offset + 8000)
  return {
    tool: request.tool,
    path,
    commit: pkg.commit,
    text: text.slice(request.offset, end),
    nextOffset: end < text.length ? end : null,
    referenceOnly: true,
  }
}

// These lightweight modules are part of Agent Zero's standard environment.
const basePythonRequirements: Record<string, string> = {
  aiohttp: "aiohttp>=3.9,<4",
  httpx: "httpx==0.28.1",
  pydantic: "pydantic==2.11.7",
  yaml: "PyYAML==6.0.2",
  dotenv: "python-dotenv==1.2.2",
  flask: "Flask>=3.1,<4",
  jsonschema: "jsonschema>=4.23,<5",
  referencing: "referencing>=0.36,<1",
  bs4: "beautifulsoup4>=4.12,<5",
  markdown: "markdown==3.7",
  websockets: "websockets>=13,<17",
  nest_asyncio: "nest-asyncio==1.6.0",
}

export function pluginPythonRequirements(files: Record<string, string>) {
  const requirements = new Map<string, string>()
  const nameOf = (value: string) =>
    value
      .split(/[\[<>=!~;\s]/, 1)[0]
      .toLowerCase()
      .replace(/[_.]/g, "-")
  const add = (value: string) =>
    requirements.set(nameOf(value), pythonRequirementSchema.parse(value))
  const declared = files["requirements.txt"]
    ? Buffer.from(files["requirements.txt"], "base64")
        .toString("utf8")
        .split(/\r?\n/)
        .map((line) => line.replace(/\s+#.*$/, "").trim())
        .filter((line) => line && !line.startsWith("#"))
    : []
  const unsupported = declared.some(
    (line) => !pythonRequirementSchema.safeParse(line).success
  )
  for (const [path, value] of Object.entries(files)) {
    if (!path.endsWith(".py")) continue
    const source = Buffer.from(value, "base64").toString("utf8")
    for (const [module, requirement] of Object.entries(basePythonRequirements)) {
      if (
        new RegExp(
          `^\\s*(?:from ${module}(?:\\.|\\s)|import ${module}(?:\\s|,|$))`,
          "m"
        ).test(source)
      )
        add(requirement)
    }
    if (/from helpers\.api import|from helpers import[^\n]*\bapi\b/.test(source))
      add("Flask>=3.1,<4")
    if (
      /from helpers(?:\.tokens| import[^\n]*\btokens\b)|import helpers\.tokens/.test(
        source
      )
    )
      add("tiktoken==0.8.0")
    if (
      /(?:from (?:python\.)?helpers(?:\.files\s+import| import[^\n]*\bfiles\b)|import (?:python\.)?helpers\.files\b|\b(?:read_prompt|parse_prompt)\s*\()/.test(
        source
      )
    ) {
      add("simpleeval==1.0.3")
      add("PyYAML==6.0.2")
    }
    if (
      /(?:from (?:python\.)?helpers(?:\.yaml\s+import| import[^\n]*\byaml\b)|import (?:python\.)?helpers\.yaml\b)/.test(
        source
      )
    )
      add("PyYAML==6.0.2")
    if (
      /(?:from|import) (?:usr\.)?plugins\.(?:_)?memory\.helpers\.memory|from helpers(?:\.memory| import[^\n]*\bmemory\b)/.test(
        source
      )
    )
      add("simpleeval==1.0.3")
  }
  // Keep all declared constraints/markers; replace inferred defaults for that package.
  const valid = declared.filter((line) => pythonRequirementSchema.safeParse(line).success)
  for (const line of valid) requirements.delete(nameOf(line))
  return {
    requirements: [...new Set([...requirements.values(), ...valid])].sort(),
    unsupported,
  }
}

export function bundledSkills(names: string[]) {
  return names.filter((name) => name.length <= 512 && skillFile.test(name)).sort()
}

// For instruction-only packages, download the documents and attribution without copying unused application assets.
export function selectPluginFiles<T extends { path: string }>(entries: T[]) {
  if (
    entries.some((e) =>
      /^(?:api\/|webui\/|hooks[.]py|initialize[.]py|extensions\/)/.test(e.path)
    ) ||
    entries.some((e) => /^tools\/[A-Za-z][A-Za-z0-9_]*\.py$/.test(e.path)) ||
    !entries.some((e) => skillFile.test(e.path))
  )
    return entries
  return entries.filter(
    (e) =>
      skillFile.test(e.path) ||
      /^(plugin\.yaml|default_config\.yaml|(?:license|licence|notice|copying)(?:[.-].*)?)$/i.test(
        e.path
      )
  )
}

export function readBundledSkill(
  reference: AgentZeroPluginReference,
  pkg: AgentZeroPluginPackage,
  request: z.infer<typeof pluginSkillRequest>
) {
  if (
    request.plugin !== reference.id ||
    pkg.id !== reference.id ||
    pkg.commit !== reference.commit ||
    !reference.skills?.includes(request.path) ||
    !skillFile.test(request.path) ||
    !Object.hasOwn(pkg.files, request.path)
  )
    throw new Error("Skill is not in this task's frozen plugin catalog")
  const text = Buffer.from(pkg.files[request.path], "base64").toString("utf8")
  const end = Math.min(text.length, request.offset + 8000)
  return {
    path: request.path,
    commit: pkg.commit,
    text: text.slice(request.offset, end),
    nextOffset: end < text.length ? end : null,
    referenceOnly: true,
  }
}

// Inspect source only. Plugin imports, hooks and setup scripts execute exclusively in a guest.
export function inspectAgentZeroPlugin(
  files: Record<string, string>,
  repository: string,
  commit: string,
  repositoryPaths = Object.keys(files)
): AgentZeroPluginPackage {
  githubRepository(repository)
  revisionSchema.parse(commit)
  const entries = Object.entries(files)
  if (
    entries.length > pluginFileLimit ||
    entries.reduce((n, [, value]) => n + value.length, 0) >
      Math.ceil(pluginByteLimit / 3) * 4 + entries.length * 4
  )
    throw new Error("Plugin package exceeds 500 files or the 8 MiB source limit")
  for (const [name, value] of entries) {
    pluginPath(name)
    if (Buffer.from(value, "base64").toString("base64") !== value)
      throw new Error(`Invalid file encoding: ${name}`)
  }
  if (
    entries.reduce((n, [, value]) => n + Buffer.byteLength(value, "base64"), 0) >
    pluginByteLimit
  )
    throw new Error("Plugin package exceeds the 8 MiB source limit")
  if (!files["plugin.yaml"])
    throw new Error("The repository root must contain plugin.yaml")
  const manifest = yamlObject(Buffer.from(files["plugin.yaml"], "base64").toString())
  const id = pluginNameSchema.parse(manifest.name)
  const tools = entries
    .map(([name]) => /^tools\/([A-Za-z][A-Za-z0-9_]*)\.py$/.exec(name)?.[1])
    .filter((name): name is string => !!name)
    .sort()
  const promptFiles = entries
    .filter(([name]) => /^prompts\/agent\.system\.tool\..*\.md$/.test(name))
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([path, value]) => ({
      path,
      text: Buffer.from(value, "base64").toString("utf8"),
    }))
  const fullPrompt = promptFiles.map((item) => item.text).join("\n\n")
  const prompts =
    fullPrompt.length <= 24000
      ? fullPrompt
      : "Tool documentation is loaded on demand with read_plugin_tool.\n" +
        promptFiles
          .map((item) => `${item.path}: ${item.text.replace(/\s+/g, " ").slice(0, 64)}`)
          .join("\n")
          .slice(0, 23000)
  const extensionPoints = [
    ...new Set(
      entries
        .map(([name]) => /^extensions\/python\/(.+)\/[^/]+[.]py$/.exec(name)?.[1])
        .filter((name): name is string => !!name)
    ),
  ].sort()
  const python = pluginPythonRequirements(files)
  const unsupported: string[] = []
  const has = (prefix: string) => repositoryPaths.some((name) => name.startsWith(prefix))
  if (has("extensions/webui/")) unsupported.push("全局界面注入点（原插件面板已接入）")
  const remainingEvents = extensionPoints.filter(
    (point) => !(supportedPluginEvents as readonly string[]).includes(point)
  )
  if (remainingEvents.length)
    unsupported.push("其他框架扩展事件：" + remainingEvents.join(", "))
  const skills = bundledSkills(Object.keys(files))
  if (has("agents/") || has("conf/"))
    unsupported.push("原平台 Agent 配置模板（子代理已接入）")
  if (python.unsupported) unsupported.push("requirements.txt 中的相对路径或非 PyPI 依赖")
  return pluginPackageSchema.parse({
    id,
    title: manifest.title ?? id,
    description: manifest.description ?? "",
    version: String(manifest.version ?? "unversioned"),
    repository,
    commit,
    files,
    tools,
    skills,
    prompt: prompts,
    runtime: 3,
    extensionPoints,
    pythonRequirements: python.requirements,
    unsupported,
    defaults: files["default_config.yaml"]
      ? yamlObject(Buffer.from(files["default_config.yaml"], "base64").toString(), true)
      : {},
  })
}

export function allowedPluginCall(references: AgentZeroPluginReference[], raw: unknown) {
  const call = pluginCallSchema.parse(raw)
  const reference = references.find((item) => item.id === call.plugin)
  if (!reference || !reference.tools.includes(call.tool))
    throw new Error("This plugin tool is not enabled in the task's frozen configuration")
  return { call, reference }
}
