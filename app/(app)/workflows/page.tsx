import { PageLayout } from "@/components/page-header"
import { CrossAppWorkflow } from "@/components/cross-app-workflow"
import { headers } from "next/headers"
import { notFound, redirect } from "next/navigation"
import Link from "next/link"
import { requireOwner } from "@/lib/auth"
import { HttpError } from "@/lib/errors"
import { getTask } from "@/lib/tasks"
import { listWorkflowVersions } from "@/lib/workflows"
import { WorkflowCompilationForm } from "@/components/workflow-compilation"
import { WorkflowRunForm } from "@/components/workflow-run"
import { WorkflowExport, WorkflowImport } from "@/components/workflow-sharing"
import { listAgents } from "@/lib/agents"
import { getT } from "@/lib/i18n/server"

const labels = {
  draft: "编译中",
  verifying: "候选 · 待验证",
  ready: "可复用",
  retired: "已停用",
  rejected: "验证未通过",
}
export default async function WorkflowsPage({
  searchParams,
}: {
  searchParams: Promise<{ source?: string | string[] }>
}) {
  const t = await getT()

  let owner
  try {
    owner = await requireOwner(await headers())
  } catch (error) {
    if (error instanceof HttpError && error.status === 401) redirect("/login")
    throw error
  }
  const id = (await searchParams).source
  if (Array.isArray(id) || (id && id.length > 100)) notFound()
  const source = id ? await getTask(owner.userId, id) : null
  const versions = await listWorkflowVersions(owner.userId)
  const agentRows = await listAgents()
  const eligible =
    source?.status === "completed" &&
    !!source.completionContract.directoryTree &&
    source.result?.verification &&
    (source.result.verification as { grade?: string }).grade === "program_checked"
  return (
    <PageLayout
      title={t("电脑流程")}
      description={t("把做过一次的电脑操作存成流程，换个参数就能再跑一遍。")}
    >
      <CrossAppWorkflow agents={agentRows.map(({ id, name }) => ({ id, name }))} />
      <WorkflowImport />
      {source && (
        <section className="card space-y-5">
          <h2 className="text-[17px] font-semibold">{t("保存为流程")}</h2>
          <Link
            className="block text-sm break-all underline"
            href={`/?task=${encodeURIComponent(source.id)}`}
          >
            {t("来源任务：{0}", source.id)}
          </Link>
          {eligible ? (
            <WorkflowCompilationForm
              source={{
                id: source.id,
                agentId: source.agentId,
                completionContract: source.completionContract,
              }}
            />
          ) : (
            <p>{t("当前仅支持单段、宿主目录树检查通过的任务。")}</p>
          )}
        </section>
      )}
      <section className="space-y-6">
        <h2 className="text-[17px] font-semibold">{t("已保存的版本")}</h2>
        {!versions.length && (
          <p className="text-sm text-muted-foreground">
            {t("还没有流程。从已完成的目录整理任务中选择“保存为流程”。")}
          </p>
        )}
        {versions.map((version) => (
          <article key={version.id} className="card space-y-4">
            <header className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="font-medium">
                {version.name} / v{version.revision}
              </h3>
              <span className="text-sm">
                {version.status === "draft" && version.importedPackage
                  ? t("导入草稿 · 待独立验证")
                  : version.status === "draft" && version.plan?.repairOrigin
                    ? t("修订草稿 · 待独立验证")
                    : version.status === "draft" &&
                        ["needs_review", "waiting_user"].includes(
                          version.compilationStatus ?? ""
                        )
                      ? t("编译暂停 · 待处理")
                      : version.status === "draft" &&
                          ["failed", "cancelled"].includes(
                            version.compilationStatus ?? ""
                          )
                        ? t("编译未完成")
                        : t(labels[version.status])}
              </span>
            </header>
            <div className="flex flex-wrap gap-4 text-sm underline">
              {version.sourceTaskId && (
                <Link href={`/?task=${encodeURIComponent(version.sourceTaskId)}`}>
                  {t("来源任务")}
                </Link>
              )}
              {version.compilationTaskId && (
                <Link href={`/?task=${encodeURIComponent(version.compilationTaskId)}`}>
                  {version.plan?.repairOrigin ? t("查看调整过程") : t("查看生成过程")}
                </Link>
              )}
            </div>
            {version.importedPackage && (
              <p className="text-sm break-all text-muted-foreground">
                {t("从分享文件导入。")}
              </p>
            )}
            {version.plan ? (
              <>
                <p className="text-sm">{version.plan.description}</p>
                <p className="text-sm break-words text-muted-foreground">
                  {t(
                    "每次可以改：{0}",
                    version.plan.parameters.map((p) => p.label).join("、")
                  )}
                </p>
                <ol className="list-decimal space-y-2 pl-6 text-sm">
                  {version.plan.steps.map((step) => (
                    <li key={step.id}>{step.label}</li>
                  ))}
                </ol>
              </>
            ) : (
              <p className="text-sm text-muted-foreground">
                {t("还没生成出可用的流程，可以打开生成过程看看原因。")}
              </p>
            )}
            {version.status === "verifying" && (
              <p className="text-sm text-muted-foreground">
                {t("换一组参数试跑一次，通过后就能正式使用。")}
              </p>
            )}
            {version.plan &&
              (version.status === "verifying" ||
                version.status === "ready" ||
                (version.status === "draft" &&
                  (!!version.plan.repairOrigin || !!version.importedPackage))) && (
                <WorkflowRunForm
                  version={{
                    id: version.id,
                    name: version.name,
                    status: version.status,
                    parameters: version.plan.parameters,
                  }}
                  agents={agentRows.map(({ id, name }) => ({ id, name }))}
                />
              )}
            {version.status === "ready" && <WorkflowExport versionId={version.id} />}
          </article>
        ))}
      </section>
    </PageLayout>
  )
}
