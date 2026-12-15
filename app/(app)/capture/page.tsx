import { headers } from "next/headers"
import { redirect, notFound } from "next/navigation"
import Link from "next/link"
import { requireOwner } from "@/lib/auth"
import { HttpError } from "@/lib/errors"
import { getT } from "@/lib/i18n/server"
import { pool } from "@/db"
import { listAgents } from "@/lib/agents"
import { previousCapture } from "@/lib/capture-tasks"
import { PageLayout } from "@/components/page-header"
import { CaptureEditor } from "./editor"
export default async function CapturePage({
  searchParams,
}: {
  searchParams: Promise<{ task?: string }>
}) {
  const { userId } = await requireOwner(await headers()).catch((e) => {
    if (e instanceof HttpError && e.status === 401) redirect("/login")
    throw e
  })
  const { task } = await searchParams
  if (task !== undefined && typeof task !== "string") notFound()
  const [t, agents, prior, { rows }] = await Promise.all([
    getT(),
    listAgents(),
    task
      ? previousCapture(userId, task).catch((e) => {
          if (e instanceof HttpError && e.status === 404) notFound()
          throw e
        })
      : null,
    pool.query<{ id: string; goal: string }>(
      "SELECT id,goal FROM tasks WHERE owner_id=$1 AND source='web' AND request_payload ? 'capture' ORDER BY created_at DESC LIMIT 20",
      [userId]
    ),
  ])
  return (
    <PageLayout
      title={t("圈选交办")}
      description={t(
        "截取屏幕或打开图片，圈出需要处理的地方。发送时同时附上原图和编号图。"
      )}
      actions={
        prior ? (
          <Link className="text-sm text-primary" href="/capture">
            {t("新建圈选")}
          </Link>
        ) : undefined
      }
    >
      <CaptureEditor
        key={task ?? "new"}
        agents={agents.map(({ id, name }) => ({ id, name }))}
        prior={prior}
      />
      {!!rows.length && (
        <section className="card space-y-3">
          <h2 className="font-semibold">{t("近期圈选")}</h2>
          {rows.map((r) => (
            <div key={r.id} className="flex items-center gap-3 text-sm">
              <Link
                className="flex-1 truncate hover:underline"
                href={"/capture?task=" + r.id}
              >
                {r.goal}
              </Link>
              <Link href={"/tasks?task=" + r.id} className="text-primary">
                {t("查看任务")}
              </Link>
            </div>
          ))}
        </section>
      )}
    </PageLayout>
  )
}
