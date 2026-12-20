import { headers } from "next/headers"
import Link from "next/link"
import { redirect } from "next/navigation"
import { requireOwner } from "@/lib/auth"
import { HttpError } from "@/lib/errors"
import { getT } from "@/lib/i18n/server"
import { listAgents } from "@/lib/agents"
import { pool } from "@/db"
import { PageLayout } from "@/components/page-header"
import { DeviceFiles, SaveCopy } from "./files"
export default async function Device() {
  const owner = await requireOwner(await headers()).catch((e) => {
    if (e instanceof HttpError && e.status === 401) redirect("/login")
    throw e
  })
  const [t, agents, { rows }] = await Promise.all([
    getT(),
    listAgents(),
    pool.query<{ id: string; name: string; size: number; task: string }>(
      "SELECT f.id,f.name,f.size,t.id AS task FROM artifacts f JOIN tasks t ON f.task_id=t.id WHERE t.owner_id=$1 AND t.status='completed' AND t.config_snapshot->>'runtime' IS DISTINCT FROM 'fixture' AND NOT t.config_snapshot ? 'lifeSession' ORDER BY f.created_at DESC LIMIT 20",
      [owner.userId]
    ),
  ])
  return (
    <PageLayout
      title={t("本机文件")}
      description={t("从系统分享、打开方式或当前设备选择资料。核对后再交给助手。")}
    >
      <DeviceFiles agents={agents.map(({ id, name }) => ({ id, name }))} />
      <section className="card space-y-3 text-sm">
        <h2 className="font-semibold">{t("保存成果到设备")}</h2>
        {!rows.length && <p>{t("有新成果时可在这里另存副本。")}</p>}
        {rows.map((r) => (
          <div
            key={r.id}
            className="flex flex-wrap items-center justify-between gap-3 border-t py-3"
          >
            <Link className="break-all hover:underline" href={"/tasks?task=" + r.task}>
              {r.name}
            </Link>
            <SaveCopy item={r} />
          </div>
        ))}
      </section>
    </PageLayout>
  )
}
