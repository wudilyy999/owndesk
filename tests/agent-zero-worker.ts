import assert from "node:assert/strict"
import { mock } from "node:test"
import type { Task } from "@/db/schema"

const commit = "a".repeat(40)
const reference = {
  id: "example",
  commit,
  title: "Example",
  tools: ["check"],
  prompt: "",
  config: { name: "OwnDesk" },
}
const task = {
  id: "resume",
  agentId: "agent",
  configSnapshot: {
    model: "fixture/plugin",
    memories: [],
    instructions: "",
    agentZeroPlugins: [reference],
  },
} as unknown as Task
const call = { plugin: "example", tool: "check", args: { value: 42 } }
let receipt: Record<string, unknown> = {
  message: "saved original result",
  breakLoopRequested: false,
  additional: null,
}
let exitCode = 0
let readCount = 0
let actionCount = 0
let reviewCount = 0

// Model-free host regression: a recovered Shell action must never prepare/import again.
mock.module(import.meta.resolve("../lib/agent-zero-plugins.ts"), {
  namedExports: {
    loadAgentZeroPackage: () => {
      throw new Error("Completed actions must reuse their receipt")
    },
  },
})
mock.module(import.meta.resolve("../lib/docker.ts"), {
  namedExports: {
    docker: () => {
      throw new Error("Recovered plugin actions must not invoke Docker")
    },
  },
})
mock.module(import.meta.resolve("../lib/workstation.ts"), {
  namedExports: {
    assertAgentControl: async () => ({ epoch: 7 }),
    workspaceRow: () => {
      throw new Error("Recovered actions must not prepare the workspace")
    },
    controller: async (_agent: string, route: string, input: { path: string }) => {
      assert.equal(route, "/fs_read")
      assert.equal(
        input.path,
        `/home/agent/.local/share/personal-agent/agent-zero/example/${commit}/.pa-results/resume-s1-a3.json`
      )
      readCount++
      return { content: JSON.stringify(receipt), truncated: false }
    },
  },
})
mock.module(import.meta.resolve("../worker/actions.ts"), {
  namedExports: {
    executeAction: async (
      _id: string,
      _segment: number,
      _action: number,
      kind: string
    ) => {
      assert.equal(kind, "shell")
      actionCount++
      return { ok: true, output: { exitCode, output: "Plugin result saved" } }
    },
    requestReview: async () => {
      reviewCount++
      return { ok: false, needsReview: true, output: {} }
    },
  },
})
const { agentZeroShellInput, executeAgentZeroTool } = await import("@/worker/agent-zero")
const legacy = agentZeroShellInput(reference, call, task)
assert.deepEqual(legacy, {
  command: `python3 '/home/agent/.local/share/personal-agent/agent-zero/example/${commit}/.pa-bridge.py' <<'PA_PLUGIN_REQUEST'\n{"plugin":"example","tool":"check","args":{"value":42},"config":{"name":"OwnDesk"},"context_id":"resume","agent_name":"OwnDesk"}\nPA_PLUGIN_REQUEST`,
  cwd: "/home/agent",
  timeout: 120,
})
const modern = agentZeroShellInput(
  { ...reference, runtime: 2, pythonRequirements: ["httpx==0.28.1"] },
  call,
  task
)
assert.equal(modern.timeout, 600)
assert(modern.command.includes('"python_requirements":["httpx==0.28.1"]'))
assert.equal((await executeAgentZeroTool(task, 1, 3, call, 7)).ok, true)
receipt = {
  ok: false,
  rejectedBeforeEffect: true,
  phase: "prepare",
  message: "Dependency install failed before importing the tool",
  breakLoopRequested: false,
  additional: null,
}
const rejected = await executeAgentZeroTool(task, 1, 3, call, 7)
assert.equal(rejected.ok, false)
assert.equal(rejected.output.rejectedBeforeEffect, true)
assert.equal(rejected.output.phase, "prepare")
assert.equal(reviewCount, 0)
exitCode = 1
assert.equal((await executeAgentZeroTool(task, 1, 3, call, 7)).needsReview, true)
assert.equal(reviewCount, 1)
assert.equal(readCount, 2)
assert.equal(actionCount, 3)
assert.equal(
  (await executeAgentZeroTool(task, 1, 3, { ...call, tool: "unlisted" }, 7)).ok,
  false
)
assert.equal(actionCount, 3)
console.log(
  "PASS: unchanged legacy action input, frozen runtime-2 dependency input, recovered receipt without dispatch, preparation rejection without effect review, failed tool requires review"
)
