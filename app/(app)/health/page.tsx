import { randomUUID } from "node:crypto"
import { headers } from "next/headers"
import { redirect } from "next/navigation"
import { requireOwner } from "@/lib/auth"
import { HttpError } from "@/lib/errors"
import { getT, getLocale } from "@/lib/i18n/server"
import { PageLayout } from "@/components/page-header"
import { Button } from "@/components/ui/button"
import { readHealth } from "@/lib/health"
import { listAgents } from "@/lib/agents"
import { Records } from "./records"
import { healthAction } from "./actions"
export default async function Health({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; error?: string }>
}) {
  const owner = await requireOwner(await headers()).catch((e) => {
    if (e instanceof HttpError && e.status === 401) redirect("/login")
    throw e
  })
  const [t, locale, agents, saved, { status, error }] = await Promise.all([
    getT(),
    getLocale(),
    listAgents(),
    readHealth(owner.userId),
    searchParams,
  ])
  return (
    <PageLayout
      title={t("健康记录")}
      description={t(
        "原文件只在本机读取，选中的每日数据加密保存。助手只会收到你主动交办的部分。"
      )}
    >
      {typeof error === "string" && (
        <p role="alert" className="text-destructive">
          {t(error)}
        </p>
      )}
      {status && (
        <p role="status">{t(status === "clear" ? "已清除健康记录" : "已更新健康记录")}</p>
      )}
      <Records
        key={saved?.revision ?? "empty"}
        request={randomUUID()}
        revision={saved?.revision ?? ""}
        stored={saved?.days ?? []}
        agents={agents.map((a) => ({ id: a.id, name: a.name }))}
      />
      {saved && (
        <form className="card grid gap-3 text-sm" action={healthAction}>
          <p>
            {t(
              "更新于 {0}",
              new Date(saved.updated).toLocaleString(locale, { timeZone: owner.timeZone })
            )}
          </p>
          <input type="hidden" name="revision" value={saved.revision} />
          <label>
            <input type="checkbox" required />{" "}
            {t("清除已保存的健康汇总，保留此前已交办的任务。")}
          </label>
          <Button type="submit" variant="outline" name="action" value="clear">
            {t("清除健康记录")}
          </Button>
        </form>
      )}
    </PageLayout>
  )
}
