import { randomUUID } from "node:crypto"
import { docker } from "@/lib/docker"
import { crossAppTemplate } from "@/lib/cross-app-template"
import { workstationHealth } from "@/lib/workstation"
import { requireOwner, requireSameOrigin } from "@/lib/auth"
import { errorResponse, HttpError } from "@/lib/errors"
import { recordDemonstration } from "@/lib/demonstrations"
import { z } from "zod"
import { DBOS } from "@dbos-inc/dbos-sdk"
import { createServer } from "node:http"
import { setTimeout as delay } from "node:timers/promises"
import { eq } from "drizzle-orm"
import { db, pool } from "@/db"
import { workstationControl } from "@/db/schema"
import { env } from "@/lib/env"
import {
  APPLICATION_NAME,
  APPLICATION_VERSION,
  closeDurableClient,
  TASK_QUEUE,
} from "@/lib/durable"
import {
  controller,
  ensureWorkstation,
  quiesceWorkstation,
  workspaceRow,
  withWorkspaceOperation,
  stopInstallationWorkstations,
  sweepIdleWorkstations,
} from "@/lib/workstation"
import { processControlRequests, waitForControlRequests } from "./control"
import { attachDesktopGateway } from "./desktop-gateway"
import { runTelegram } from "@/lib/telegram/bridge"
import { channelTick } from "@/lib/channels/hub"
import { runWechat } from "@/lib/channels/wechat"
import { resumeMonthlyBudgets } from "./budgets"
import { startRoutineSchedule } from "./routines"
import { sweepVault } from "@/lib/vault"
import { assertWorkstationNetwork } from "./network"
import { registerRunningVersion, requestSwitch } from "@/lib/versions"
import {
  adoptImprovement,
  forkImprovement,
  startOfficialMerge,
  abandonImprovement,
  reviseImprovement,
  confirmImprovementProposal,
} from "@/lib/evolution/improvements"

import {
  closeTrialAtShutdown,
  reclaimTrialAtStartup,
  trial,
  withTrialClosed,
} from "@/lib/evolution/trial"
import { trialCommand } from "@/lib/evolution/trial-input"

export async function startWorker() {
  const lease = await pool.connect()
  let failing = false
  async function failStop(error: unknown) {
    if (failing) return
    failing = true
    console.error(
      "Worker control or database lease failed; stopping installation workstations",
      error
    )
    try {
      await stopInstallationWorkstations()
    } catch (stopError) {
      console.error(
        "Emergency workstation stop failed; operator intervention required",
        stopError
      )
    }
    process.exit(1)
  }
  lease.on("error", (error) => {
    void failStop(error)
  })
  const {
    rows: [lock],
  } = await lease.query<{ acquired: boolean }>(
    "SELECT pg_try_advisory_lock(71261197) AS acquired"
  )
  if (!lock.acquired)
    throw new Error("Another worker owns this database; only one worker is supported")
  await assertWorkstationNetwork("restore")
  // Only the worker holding the installation lease may reclaim a crashed preview.
  const { clearDevPreview } = await import("@/lib/evolution/dev-preview")
  if (env.PA_DEPLOY_DIR)
    await reclaimTrialAtStartup().catch(() =>
      console.warn("Candidate trial cleanup will retry on use")
    )
  await clearDevPreview().catch(() =>
    console.warn(
      "Could not reclaim development preview at worker startup; retrying on preview use"
    )
  )
  await pool.query(
    "UPDATE task_model_attempts SET status='unknown',error='Worker stopped during model request' WHERE status='pending'"
  )

  await (await import("./task-children")).recoverTaskChildren()

  // Fence surviving workstation processes before DBOS replays any task.
  for (const workspace of await db.select().from(workstationControl)) {
    if (!workspace.activeTaskId || workspace.mode === "quarantined") continue
    const shell = await pool.query(
      "SELECT 1 FROM task_actions WHERE task_id=$1 AND kind='shell' AND boot_id=$2 LIMIT 1",
      [workspace.activeTaskId, workspace.bootId]
    )
    if (!shell.rowCount) await ensureWorkstation(workspace.agentId)
    await withWorkspaceOperation(workspace.agentId, async () => {
      const row = await workspaceRow(workspace.agentId)
      const epoch = row.epoch + 1
      await db
        .update(workstationControl)
        .set({ mode: "quiescing", epoch, updatedAt: new Date() })
        .where(eq(workstationControl.agentId, row.agentId))
      const quiet = await quiesceWorkstation(row.agentId, epoch, true, !!shell.rowCount)
      const mode = row.mode === "human" && !row.desiredMode ? "human" : "idle"
      await controller(row.agentId, "/control", { epoch: epoch + 1, mode })
      await db
        .update(workstationControl)
        .set({
          mode,
          epoch: epoch + 1,
          bootId: quiet.bootId,
          activeActionId: null,
          updatedAt: new Date(),
        })
        .where(eq(workstationControl.agentId, row.agentId))
    })
  }

  DBOS.setConfig({
    name: APPLICATION_NAME,
    systemDatabaseUrl: env.DATABASE_URL,
    applicationVersion: APPLICATION_VERSION,
    executorID: "primary",
    logLevel: "info",
    useListenNotify: true,
  })
  await DBOS.launch()
  await DBOS.registerQueue(TASK_QUEUE, {
    partitionConcurrency: 1,
    workerConcurrency: 4,
    minPollingIntervalMs: 200,
  })
  await startRoutineSchedule()
  void registerRunningVersion().catch((error) =>
    console.error("Recording the running version failed", error)
  )
  const server = workerHttpServer()
  const closeGateway = attachDesktopGateway(server)
  const listenHost =
    env.WORKER_HOST === "127.0.0.1" && !env.WORKSTATION_NETWORK ? "::" : env.WORKER_HOST
  server.listen(env.WORKER_PORT, listenHost, () =>
    console.log(`Worker ready on ${listenHost}:${env.WORKER_PORT}`)
  )
  const abort = new AbortController()
  const controls = (async () => {
    let lastBudgetCheck = 0
    while (!abort.signal.aborted) {
      await processControlRequests()
      if (Date.now() - lastBudgetCheck >= 5000) {
        await resumeMonthlyBudgets()
        await sweepVault()
        lastBudgetCheck = Date.now()
      }
      await delay(250, undefined, { signal: abort.signal })
    }
  })().catch(async (error) => {
    if (!abort.signal.aborted) await failStop(error)
  })
  const telegram = runTelegram(abort.signal).catch(async (error) => {
    if (!abort.signal.aborted) await failStop(error)
  })
  // QQ / WeChat / Telegram companion channels: answer saved inbound messages, send queued ones
  const channels = (async () => {
    while (!abort.signal.aborted) {
      await channelTick().catch((error) => console.error("channel tick failed", error))
      await delay(2000, undefined, { signal: abort.signal })
    }
  })().catch(() => {})
  const wechat = runWechat(abort.signal).catch(() => {})
  const idleWorkstations = (async () => {
    while (!abort.signal.aborted) {
      const stopped = await sweepIdleWorkstations()
      if (stopped.length) console.log("Idle workstations stopped", stopped)
      await delay(30000, undefined, { signal: abort.signal })
    }
  })().catch(async (error) => {
    if (abort.signal.aborted && (error as NodeJS.ErrnoException).code === "ABORT_ERR")
      return
    await failStop(error)
  })

  const pluginServices = (async () => {
    while (!abort.signal.aborted) {
      await (await import("./agent-zero-services")).pluginServiceTick(abort.signal)
      await delay(2000, undefined, { signal: abort.signal })
    }
  })().catch(async (error) => {
    if (!abort.signal.aborted) await failStop(error)
  })

  async function shutdown() {
    server.close()
    abort.abort()
    await closeTrialAtShutdown().catch(() =>
      console.warn("Candidate trial will be reclaimed on restart")
    )
    await closeGateway()
    await controls
    await telegram
    await channels
    await wechat
    await idleWorkstations
    await pluginServices
    await stopInstallationWorkstations()
    await waitForControlRequests()
    await DBOS.shutdown({ workflowCompletionTimeoutMS: 1000 })
    await closeDurableClient()
    lease.release()
    await pool.end()
    process.exit(0)
  }
  process.once("SIGTERM", shutdown)
  process.once("SIGINT", shutdown)
}

// HTTP controls are independent of the installation lease and worker background loops.
export function workerHttpServer() {
  return createServer((req, res) => {
    if (
      [
        "/internal/demonstrations/record",
        "/internal/workflows/template",
        "/internal/versions/switch",
        "/internal/versions/official",
        "/internal/child-control",
        "/internal/plugin-operation",
        "/internal/plugin-uninstall",
        "/internal/plugin-install",
        "/internal/source-review",
        "/internal/improvements",
        "/internal/improvement-trial",
      ].includes(req.url ?? "") &&
      req.method === "POST"
    ) {
      void (async () => {
        try {
          const headers = new Headers()
          for (const [key, value] of Object.entries(req.headers))
            if (value) headers.set(key, Array.isArray(value) ? value.join(", ") : value)
          const request = new Request(`${env.APP_URL}/internal`, { headers })
          requireSameOrigin(request)
          const owner = await requireOwner(headers)
          const chunks: Buffer[] = []
          let size = 0
          for await (const chunk of req) {
            size += chunk.length
            if (size > (req.url === "/internal/plugin-operation" ? 65536 : 16384))
              throw new HttpError(413, "Worker request too large")
            chunks.push(chunk)
          }
          const input = JSON.parse(Buffer.concat(chunks).toString())
          let result
          if (req.url === "/internal/plugin-install") {
            result = await (
              await import("@/lib/agent-zero-management")
            ).installManagedAgentZeroPlugin(owner.userId, input)
          } else if (req.url === "/internal/plugin-uninstall") {
            result = await (
              await import("@/lib/agent-zero-management")
            ).uninstallAgentZeroPlugin(owner.userId, input)
          } else if (req.url === "/internal/plugin-operation") {
            result = await (
              await import("@/lib/agent-zero-operations")
            ).runPluginOperation(owner.userId, input)
          } else if (req.url === "/internal/child-control") {
            result = await (
              await import("./task-children")
            ).ownerChildControl(owner.userId, input)
          } else if (req.url === "/internal/source-review") {
            result = await (
              await import("@/lib/evolution/source-review")
            ).sourceReview(owner.userId, input)
          } else if (req.url === "/internal/improvement-trial") {
            const { objectiveId, command } = z
              .object({ objectiveId: z.string().min(1).max(100), command: trialCommand })
              .parse(input)
            result = await trial(owner.userId, objectiveId, command)
          } else if (req.url === "/internal/improvements") {
            const body = z
              .discriminatedUnion("action", [
                z.object({
                  action: z.literal("manual"),
                  id: z.uuid(),
                  agentId: z.uuid(),
                  request: z.string().trim().min(1).max(2000),
                  requestId: z.uuid(),
                  autoAdopt: z.boolean().default(false),
                }),
                z.object({
                  action: z.literal("issue"),
                  issueId: z.string().min(1).max(100),
                  decision: z.enum(["start", "dismiss"]),
                }),
                z.object({
                  action: z.literal("fork"),
                  roundNo: z.number().int().positive(),
                  note: z.string().trim().min(1).max(4000),
                  requestId: z.string().uuid(),
                  objectiveId: z.string().min(1).max(100),
                }),
                z.object({
                  action: z.literal("revise"),
                  objectiveId: z.string().min(1).max(100),
                  note: z.string().trim().min(1).max(2000),
                }),
                z.object({
                  action: z.literal("confirm"),
                  autoAdopt: z.boolean().optional(),
                  candidateCount: z.number().int().min(2).max(100000).optional(),
                  personalEvaluation: z
                    .object({ priority: z.enum(["quality", "cost", "speed"]) })
                    .optional(),
                  messageId: z.string().min(1).max(100),
                  checklist: z
                    .array(z.string().trim().min(1).max(300))
                    .min(1)
                    .max(12)
                    .optional(),
                }),
                z.object({
                  action: z.enum(["adopt", "abandon"]),
                  versionId: z.string().min(1).max(100).optional(),
                  objectiveId: z.string().min(1).max(100),
                }),
              ])
              .parse(input)
            result =
              body.action === "manual"
                ? {
                    objectiveId: (
                      await (
                        await import("@/lib/evolution/manual-evolution")
                      ).startManualImprovement(
                        owner.userId,
                        body.agentId,
                        body.id,
                        body.request,
                        body.requestId,
                        body.autoAdopt
                      )
                    ).id,
                  }
                : body.action === "issue"
                  ? await (
                      await import("@/lib/evolution/weaknesses")
                    ).decideWeakness(owner.userId, body.issueId, body.decision)
                  : body.action === "fork"
                    ? await forkImprovement(
                        owner.userId,
                        body.objectiveId,
                        body.roundNo,
                        body.note,
                        body.requestId
                      )
                    : body.action === "confirm"
                      ? {
                          objectiveId: (
                            await confirmImprovementProposal(
                              owner.userId,
                              body.messageId,
                              body.checklist,
                              body.autoAdopt,
                              body.personalEvaluation,
                              body.candidateCount
                            )
                          ).id,
                        }
                      : await withTrialClosed(
                          owner.userId,
                          body.objectiveId,
                          async () => {
                            if (body.action === "adopt")
                              return adoptImprovement(
                                owner.userId,
                                body.objectiveId,
                                body.versionId
                              )
                            if (body.action === "revise")
                              await reviseImprovement(
                                owner.userId,
                                body.objectiveId,
                                body.note
                              )
                            else await abandonImprovement(owner.userId, body.objectiveId)
                            return { status: body.action }
                          },
                          body.action === "adopt" ? body.versionId : undefined
                        )
          } else if (req.url === "/internal/versions/official") {
            const body = z
              .discriminatedUnion("action", [
                z.object({ action: z.literal("discover") }),
                z.object({
                  action: z.enum(["merge", "discard"]),
                  revision: z.string().regex(/^[a-f0-9]{40}$/),
                  fromId: z.string().min(1).max(100),
                }),
              ])
              .parse(input)
            result =
              body.action === "discover"
                ? await (
                    await import("@/lib/evolution/official")
                  ).discoverOfficial(owner.userId)
                : await startOfficialMerge(
                    owner.userId,
                    body.revision,
                    body.fromId,
                    body.action === "discard"
                  )
          } else if (req.url === "/internal/versions/switch")
            result = await requestSwitch(
              z.object({ versionId: z.string().min(1).max(64) }).parse(input).versionId
            )
          else if (req.url === "/internal/demonstrations/record")
            result = await recordDemonstration(
              owner.userId,
              z.uuid().parse(input.id),
              input
            )
          else {
            const { agentId, source } = z
              .object({
                agentId: z.string().min(1),
                source: z.enum(["Browser", "Writer"]).default("Browser"),
              })
              .parse(input)
            const workspace = await ensureWorkstation(agentId),
              health = await workstationHealth(agentId)
            const [container] = JSON.parse(
              (
                await docker(["inspect", workspace.containerName], {
                  maxOutputBytes: 100000,
                })
              ).stdout.toString()
            )
            result = crossAppTemplate(
              {
                workstationImageId: container.Image,
                guestProtocol: health.protocolVersion,
                locale: (container.Config.Env as string[])
                  .find((value) => value.startsWith("LANG="))!
                  .slice(5),
                application: "Desktop",
              },
              randomUUID(),
              source
            )
          }
          res
            .writeHead(200, { "Content-Type": "application/json" })
            .end(JSON.stringify(result))
        } catch (error) {
          const response = errorResponse(error)
          res
            .writeHead(response.status, { "Content-Type": "application/json" })
            .end(await response.text())
        }
      })()
      return
    }
    if (req.url !== "/health") {
      res.writeHead(404).end()
      return
    }
    res
      .writeHead(200, { "Content-Type": "application/json" })
      .end(JSON.stringify({ ready: true, version: APPLICATION_VERSION }))
  })
}
