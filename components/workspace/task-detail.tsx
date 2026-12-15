import { CorrectArtifact } from "@/components/correct-artifact"
import { ChildControls } from "./child-controls"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { TaskRequest } from "@/components/task-request"
import { Desktop } from "@/components/desktop"
import { ReportComparison } from "@/components/report-comparison"
import type { ComparisonResult } from "@/lib/report-comparison"
import { PaymentResultEvidence } from "@/components/vault/payment-submit"
import type { PaymentResultReceipt } from "@/lib/payment-schema"
import { useT } from "@/lib/i18n/client"

export type Summary = {
  id: string
  agentId: string
  conversationAgentId: string
  teamId?: string
  requestPayload?: { capture?: { source: string } }
  threadId: string | null
  threadTurn: number | null
  goal: string
  status: string
  createdAt: string
}
export type TaskEvent = {
  seq: number
  type: string
  payload: Record<string, unknown>
  created_at: string
}
export type Detail = Summary & {
  canSupplement: boolean
  supplements: { seq: number; text: string }[]
  thread: { id: string; title: string | null } | null
  updatedAt: string
  agentId: string
  configSnapshot: { runtime: "fixture" | "agent"; teamMode?: "discuss" | "work" }
  usage: {
    decisions: number
    known_cost_micros: string
    unknown_cost_attempts: number
    uncertain_attempts: number
  }
  cancelRequestedAt: string | null
  control: { mode: string; epoch: number; desiredMode: string | null } | null
  requests: {
    id: string
    kind: string
    status: string
    payloadVersion: number
    payload: Record<string, unknown>
  }[]
  actions: { segmentNo: number; actionNo: number; kind: string; status: string }[]
  paymentResults: PaymentResultReceipt[]
  activeSegment: number
  segments: {
    segmentNo: number
    agentId: string
    name: string
    model: string
    brief: string | null
  }[]
  error: string | null
  result: Record<string, unknown> | null
  workflowRun?: {
    versionId: string
    purpose: string
    totalSteps: number
    step: number
    phase: string
    blockedReason: string | null
    allowRepair: boolean
    repairStatus: string | null
    repairCursor: number | null
    draftVersionId: string | null
  } | null
  artifacts: { id: string; name: string; size: number; verification: { grade: string } }[]
}
const eventLabels: Record<string, string> = {
  accepted: "收到任务",
  progress: "进展",
  completed: "完成",
  cancelled: "已取消",
  owner_supplement: "你补充了要求",
  handoff_prepared: "交给另一个助手",
  child_started: "分出子任务",
  child_result: "子任务完成",
  lab_child_started: "分出子任务",
  lab_child_result: "子任务完成",
  lab_child_note: "你给子任务的指导",
  upload_imported: "收到文件",
  memory_changed: "更新了记忆",
  desktop_environment: "准备电脑",
}

export const labels: Record<string, string> = {
  queued: "排队中",
  running: "执行中",
  completed: "已完成",
  failed: "失败",
  waiting_user: "等待你处理",
  needs_review: "待复核",
  cancelled: "已取消",
  verifying: "核对中",
}

function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

export function TaskDetail({
  detail,
  events,
  streamState,
  inConversation,
  controlBusy,
  idleTakeover,
  toggleIdleTakeover,
  handbackNote,
  setHandbackNote,
  controlAction,
}: {
  detail: Detail
  events: TaskEvent[]
  streamState: string
  inConversation: boolean
  controlBusy: boolean
  idleTakeover: boolean
  toggleIdleTakeover: () => void
  handbackNote: string
  setHandbackNote: (note: string) => void
  controlAction: (url: string, body?: Record<string, unknown>) => Promise<void>
}) {
  const t = useT()

  const takeoverRequest = detail.requests.find(
    (request) =>
      request.kind === "takeover" && ["pending", "decided"].includes(request.status)
  )
  const children = events.filter((e) =>
    ["child_started", "lab_child_started"].includes(e.type)
  )
  const reports = new Map(
    events
      .filter((e) => ["child_result", "lab_child_result"].includes(e.type))
      .map((e) => [e.payload.id, e.payload])
  )
  const active = !["completed", "cancelled", "failed"].includes(detail.status)
  const usesDesktop =
    detail.configSnapshot.runtime !== "fixture" &&
    detail.configSnapshot.teamMode !== "discuss"
  const progress = events.filter((e) => e.type in eventLabels)
  return (
    <section
      aria-label={t("任务详情")}
      data-task-id={detail.id}
      className="card space-y-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-3.5">
        <h2 className="text-[17px] font-semibold">
          {t(labels[detail.status] ?? detail.status)}
        </h2>
        {streamState === "连接中断，自动续接" && (
          <span className="rounded-full border border-border/70 bg-muted/60 px-2.5 py-0.5 text-xs text-muted-foreground">
            {t("正在重新连接…")}
          </span>
        )}
      </div>
      <p className="text-sm break-words">{detail.goal}</p>
      {detail.requestPayload?.capture && (
        <Link
          className="inline-flex text-sm text-primary hover:underline"
          href={"/capture?task=" + detail.id}
        >
          {t("查看标注与比对")}
        </Link>
      )}
      {detail.segments.length > 1 && (
        <section aria-label={t("助手交接记录")} className="panel mt-4 p-3.5 text-sm">
          <h4 className="font-medium">{t("参与的助手")}</h4>
          <ol className="mt-2 space-y-3">
            {detail.segments.map((segment) => (
              <li key={segment.segmentNo} className="space-y-1 break-words">
                <p>
                  {segment.name} ·{" "}
                  {segment.segmentNo === detail.activeSegment ? t("正在做") : t("已交出")}
                </p>
                {segment.brief && (
                  <p className="text-xs">{t("交接说明：{0}", segment.brief)}</p>
                )}
              </li>
            ))}
          </ol>
        </section>
      )}
      {active && detail.control?.mode === "human" && (
        <label className="mt-4 block space-y-2 text-sm">
          {t("交还时的说明（可选）")}
          <Textarea
            aria-label={t("交还说明")}
            value={handbackNote}
            onChange={(event) => setHandbackNote(event.target.value)}
            maxLength={4000}
            placeholder={t("例如已登录，请继续下载本周报表")}
          />
        </label>
      )}
      {active && (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          {detail.control?.mode === "human" &&
          !detail.control.desiredMode &&
          takeoverRequest ? (
            <Button
              disabled={controlBusy}
              onClick={() =>
                controlAction(`/api/task-requests/${takeoverRequest.id}/respond`, {
                  decision: "handback",
                  payloadVersion: takeoverRequest.payloadVersion,
                  response: { note: handbackNote },
                })
              }
            >
              {t("交还给助手")}
            </Button>
          ) : (
            detail.control && (
              <Button
                variant="secondary"
                disabled={
                  controlBusy ||
                  !!detail.control.desiredMode ||
                  ["quiescing", "quarantined"].includes(detail.control.mode) ||
                  !!detail.cancelRequestedAt
                }
                onClick={() =>
                  controlAction(`/api/tasks/${detail.id}/takeover`, {
                    requestId: crypto.randomUUID(),
                    reason: t("主人接管桌面"),
                  })
                }
              >
                {detail.control.desiredMode === "human" ||
                detail.control.mode === "quiescing"
                  ? t("正在让助手停手…")
                  : t("接管桌面")}
              </Button>
            )
          )}
          <Button
            variant="outline"
            disabled={controlBusy || !!detail.cancelRequestedAt}
            onClick={() => controlAction(`/api/tasks/${detail.id}/cancel`)}
          >
            {detail.cancelRequestedAt ? t("正在停止…") : t("取消任务")}
          </Button>
        </div>
      )}
      {!active && usesDesktop && (
        <details className="panel mt-4 p-3 open:space-y-3">
          <summary className="cursor-pointer text-sm font-medium">
            {t("查看电脑屏幕")}
          </summary>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant={idleTakeover ? "default" : "secondary"}
              onClick={toggleIdleTakeover}
            >
              {idleTakeover ? t("结束接管") : t("接管桌面")}
            </Button>
          </div>
          <Desktop
            key={detail.agentId}
            agentId={detail.agentId}
            epoch={detail.control?.epoch ?? 0}
            takeover={idleTakeover}
            enabled={
              !detail.control ||
              (["human", "agent", "idle"].includes(detail.control.mode) &&
                !detail.control.desiredMode)
            }
          />
        </details>
      )}
      {active && usesDesktop && (
        <Desktop
          key={detail.agentId}
          agentId={detail.agentId}
          epoch={detail.control?.epoch ?? 0}
          takeover={detail.control?.mode === "human" && !detail.control.desiredMode}
          enabled={
            !detail.control ||
            (["human", "agent", "idle"].includes(detail.control.mode) &&
              !detail.control.desiredMode)
          }
        />
      )}
      {active &&
        detail.requests
          .filter(
            (request) =>
              request.kind !== "takeover" &&
              ["pending", "decided"].includes(request.status)
          )
          .map((request) => (
            <TaskRequest
              key={request.id}
              request={request}
              busy={controlBusy}
              onRespond={(decision, response) =>
                controlAction(`/api/task-requests/${request.id}/respond`, {
                  decision,
                  response,
                  payloadVersion: request.payloadVersion,
                })
              }
            />
          ))}
      {!inConversation && typeof detail.result?.summary === "string" && (
        <article
          aria-label={t("交付结果")}
          className="panel mt-5 p-4 text-[14.5px] leading-7 break-words whitespace-pre-wrap sm:p-5"
        >
          {detail.result.summary}
        </article>
      )}
      {detail.workflowRun && (
        <section className="my-4 space-y-2 border-l-2 pl-4 text-sm">
          <h3 className="font-medium">
            {t(
              "{0} · 步骤 {1}/{2}",
              detail.workflowRun.purpose === "verify" ? t("试跑流程") : t("按流程执行"),
              Math.min(detail.workflowRun.step + 1, detail.workflowRun.totalSteps),
              detail.workflowRun.totalSteps
            )}
          </h3>
          <p className="text-muted-foreground">
            {detail.workflowRun.repairStatus
              ? t(
                  "流程调整：{0}",
                  (
                    {
                      requesting: t("等你确认"),
                      accepted: t("已采用"),
                      rejected: t("已停止"),
                    } as Record<string, string>
                  )[detail.workflowRun.repairStatus]
                )
              : detail.workflowRun.allowRepair
                ? t("遇到变化时可以调整一次。")
                : t("严格按流程执行。")}
          </p>
          {detail.workflowRun.draftVersionId && <p>{t("调整后的流程还要试跑一次。")}</p>}
          {detail.workflowRun.blockedReason && (
            <p className="break-words">
              {t("停止原因：{0}", detail.workflowRun.blockedReason)}
            </p>
          )}
          <Link href="/workflows" className="underline underline-offset-4">
            {t("查看电脑流程")}
          </Link>
        </section>
      )}
      {detail.status === "completed" && (
        <Link
          href={
            detail.result?.manualDraft
              ? "/manuals"
              : `/manuals?source=${encodeURIComponent(detail.id)}`
          }
          className="block text-sm underline underline-offset-4"
        >
          {detail.result?.manualDraft ? t("查看手册草稿") : t("把这次做法存成手册")}
        </Link>
      )}
      {detail.status === "completed" &&
        !!(detail.result?.workflow || detail.result?.directoryTree) && (
          <Link
            href={
              detail.result?.workflow
                ? "/workflows"
                : `/workflows?source=${encodeURIComponent(detail.id)}`
            }
            className="block text-sm underline underline-offset-4"
          >
            {detail.result?.workflow ? t("查看保存的流程") : t("存成可重复的电脑流程")}
          </Link>
        )}
      {!!detail.result?.comparison && (
        <ReportComparison result={detail.result.comparison as ComparisonResult} />
      )}
      {detail.paymentResults.map((result, index) => (
        <PaymentResultEvidence key={index} result={result} />
      ))}
      {detail.usage.decisions > 0 && (
        <p className="mt-4 text-xs leading-5 text-muted-foreground">
          {t(
            "{0} 步 · 约 ${1}{2}",
            detail.usage.decisions,
            (Number(detail.usage.known_cost_micros) / 1000000).toFixed(4),
            detail.usage.unknown_cost_attempts + detail.usage.uncertain_attempts > 0
              ? t("（部分费用未计入）")
              : ""
          )}
        </p>
      )}
      {children.length > 0 && (
        <section aria-label={t("子任务")} className="space-y-2">
          <h3 className="font-medium">{t("子任务")}</h3>
          {children.map((e) => {
            const r = reports.get(e.payload.id)
            const state = String(r?.status ?? "running")
            const labels: Record<string, string> = {
              running: t("进行中"),
              completed: t("已完成"),
              interrupted: t("已中断"),
              cancelled: t("已取消"),
              failed: t("失败"),
            }
            return (
              <details key={e.seq} className="panel p-2.5 text-sm">
                <summary className="cursor-pointer">
                  {t(labels[state] ?? state)} · {String(e.payload.brief)}
                </summary>
                <p className="whitespace-pre-wrap">{String(r?.detail ?? t("还在做…"))}</p>
                {Array.isArray(e.payload.receipts) && e.payload.receipts.length > 0 && (
                  <p>{t("参考：{0}", e.payload.receipts.join("、"))}</p>
                )}
                {e.type === "lab_child_started" && (
                  <p>
                    {t(
                      "用了 {0} 步 · 约 ${1}{2}",
                      events.filter(
                        (n) => n.type === "child_charge" && n.payload.id === e.payload.id
                      ).length,
                      (
                        events
                          .filter(
                            (n) =>
                              n.type === "child_charge" && n.payload.id === e.payload.id
                          )
                          .reduce(
                            (sum, n) => sum + Number(n.payload.costMicros ?? 0),
                            0
                          ) / 1e6
                      ).toFixed(6),
                      events.some(
                        (n) =>
                          n.type === "child_charge" &&
                          n.payload.id === e.payload.id &&
                          n.payload.costMicros == null
                      )
                        ? t("（部分费用未计入）")
                        : ""
                    )}
                  </p>
                )}
                <ChildControls
                  id={String(e.payload.id)}
                  lab={e.type === "lab_child_started"}
                  task={detail.id}
                  active={active}
                  running={state === "running"}
                  complete={state === "completed"}
                  send={controlAction}
                />
                {events
                  .filter(
                    (n) => n.type === "lab_child_note" && n.payload.id === e.payload.id
                  )
                  .map((n) => (
                    <p key={n.seq}>{t("你的指导：{0}", String(n.payload.text))}</p>
                  ))}
                {r && e.type !== "lab_child_started" && (
                  <p>
                    {t(
                      "费用：{0}",
                      r.costMicros == null
                        ? t("未计入")
                        : `$${(Number(r.costMicros) / 1e6).toFixed(6)}`
                    )}
                  </p>
                )}
              </details>
            )
          })}
        </section>
      )}
      {events.some((e) => e.type === "project_access") && (
        <details>
          <summary className="cursor-pointer text-sm text-muted-foreground">
            {t("用到的项目说明和技能")}
          </summary>
          <ul className="mt-2 space-y-1 text-sm">
            {events
              .filter((e) => e.type === "project_access")
              .map((e) => (
                <li key={e.seq}>
                  {String(e.payload.path ?? e.payload.tool ?? t("项目说明"))}{" "}
                  {["permissions", "rules", "skills"]
                    .flatMap((k) =>
                      Array.isArray(e.payload[k]) ? (e.payload[k] as string[]) : []
                    )
                    .join("、")}
                </li>
              ))}
          </ul>
        </details>
      )}
      <details className="my-5">
        <summary className="cursor-pointer text-sm text-muted-foreground">
          {t("过程记录（{0}", progress.length)}）
        </summary>
        <ol className="my-6 space-y-4" aria-live="polite">
          {progress.map((event, index) => (
            <li key={event.seq} className="flex gap-4 text-sm">
              <span className="w-5 shrink-0 text-muted-foreground">{index + 1}</span>
              <div>
                <span className="font-medium">{t(eventLabels[event.type])}</span>
                <p className="mt-1 break-words text-muted-foreground">
                  {String(
                    event.payload.message ??
                      event.payload.summary ??
                      event.payload.text ??
                      event.payload.goal ??
                      event.payload.error ??
                      ""
                  )}
                </p>
              </div>
            </li>
          ))}
        </ol>
      </details>
      {detail.error && (
        <p role="alert" className="text-sm text-destructive">
          {detail.error}
        </p>
      )}
      {detail.artifacts.map((file) => (
        <div
          key={file.id}
          className="flex items-center justify-between gap-3 border-t border-border py-4"
        >
          <div>
            <a
              className="text-sm font-medium break-all underline underline-offset-4"
              href={`/api/artifacts/${file.id}`}
            >
              {file.name}
            </a>
            <p className="mt-1 text-xs text-muted-foreground">
              {formatSize(file.size)}
              {file.verification.grade === "program_checked" ? t(" · 格式已检查") : ""}
            </p>
          </div>
          {detail.status === "completed" && <CorrectArtifact file={file} />}
          <a className="text-sm underline" href={`/api/artifacts/${file.id}`}>
            {t("下载")}
          </a>
        </div>
      ))}
    </section>
  )
}
