"use client"
// Versions: what is running, the versions kept for one-click rollback, switch history.
import { SourceReview } from "./source-review"
import { PageLayout } from "@/components/page-header"
import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import type { VersionsOverview } from "@/lib/versions"
import { translateMessage, useLocale, useT } from "@/lib/i18n/client"

const statusLabels: Record<string, string> = {
  active: "正在使用",
  retained: "保留中",
  rejected: "上线后出了问题",
  pruned: "已清理",
  candidate: "改进中",
  evaluating: "检查中",
  ready: "可以上线",
}
const actionLabels: Record<string, string> = {
  promote: "上线",
  rollback: "手动切换",
  auto_rollback: "自动换回",
}
const deploymentLabels: Record<string, string> = {
  running: "进行中",
  healthy: "运行正常",
  rolled_back: "已换回旧版本",
  failed: "没完成，需要处理",
}

export function Versions({ initial }: { initial: VersionsOverview }) {
  const t = useT()
  const locale = useLocale()

  const [data, setData] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [fork, setFork] = useState<{
    id: string
    roundNo: number
    note: string
    requestId: string
  } | null>(null)
  const [created, setCreated] = useState("")
  async function submitFork() {
    if (!fork || busy) return
    setBusy(true)
    setError("")
    try {
      const response = await fetch(`/api/improvements/${encodeURIComponent(fork.id)}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "fork",
          roundNo: fork.roundNo,
          note: fork.note,
          requestId: fork.requestId,
        }),
      })
      const result = await response.json()
      if (!response.ok) throw new Error(translateMessage(result.error))
      setCreated(result.objectiveId)
      setFork(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  const running = data.deployments.find((item) => item.status === "running")

  async function refresh() {
    const fresh = await fetch("/api/versions")
    if (fresh.ok) setData(await fresh.json())
  }
  useEffect(() => {
    const timer = setInterval(
      () => void refresh().catch(() => {}),
      running ? 3000 : 15000
    )
    return () => clearInterval(timer)
  }, [running])

  async function switchTo(versionId: string) {
    setBusy(true)
    setError("")
    try {
      const response = await fetch("/api/versions/switch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ versionId }),
      })
      const result = await response.json()
      if (!response.ok) throw new Error(translateMessage(result.error))
      await refresh()
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error))
    } finally {
      setBusy(false)
    }
  }

  const date = (value: string | Date | null) =>
    value ? new Date(value).toLocaleString(locale, { hour12: false }) : ""
  const label = (id: string | null) =>
    data.versions.find((version) => version.id === id)?.label ?? t("未知版本")
  const active = data.versions.find((version) => version.status === "active")
  const kept = data.versions.filter((version) => version.status === "retained")
  return (
    <PageLayout
      title={t("版本")}
      description={t("当前正在使用的版本和保留的旧版本。任何时候都可以一键切回。")}
    >
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {!data.enabled && (
        <p className="text-sm text-muted-foreground">
          {t("当前安装方式不支持切换版本。用一键安装脚本部署后即可使用。")}
        </p>
      )}
      {running && (
        <p role="status" className="rounded-xl border border-border p-4 text-sm">
          {t(
            "正在{0}到 {1}",
            t(actionLabels[running.action]),
            label(running.toVersionId)
          )}
          …
        </p>
      )}
      <section
        aria-label={t("当前版本")}
        className="rounded-2xl border border-border bg-surface p-5 shadow-2xs"
      >
        <h2 className="font-medium">{t("当前版本")}</h2>
        {active ? (
          <p className="mt-2 text-sm" data-testid="active-version">
            {active.label}
            <span className="text-muted-foreground">
              {t(" · {0} 起使用", date(active.promotedAt))}
            </span>
          </p>
        ) : (
          <p className="mt-2 text-sm text-muted-foreground">{t("还没有记录。")}</p>
        )}
      </section>
      {active?.kind === "local" && data.enabled && (
        <section
          className="space-y-3 rounded-2xl border border-border bg-surface p-5 shadow-2xs"
          aria-label={t("官方升级")}
        >
          <h2 className="font-medium">{t("官方更新")}</h2>
          {data.officialOffer?.fromId === active.id ? (
            <p className="text-sm text-muted-foreground">
              {t(
                "有新的官方版本。你的 {0} 项自定义改进可以一起带过去。",
                data.officialOffer.requests.length
              )}
            </p>
          ) : (
            <p className="text-sm text-muted-foreground">
              {t("这台助手改过自己。升级时会把你的改进带到新版本上，检查通过后再上线。")}
            </p>
          )}
          {[
            "discover",
            ...(data.officialOffer?.fromId === active.id ? ["merge", "discard"] : []),
          ].map((action) => (
            <Button
              key={action}
              disabled={busy || !!running}
              onClick={async () => {
                setBusy(true)
                setError("")
                try {
                  const r = await fetch("/api/versions/official", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      action,
                      fromId: active.id,
                      revision: data.officialOffer?.revision,
                    }),
                  })
                  const out = await r.json()
                  if (!r.ok) throw new Error(out.error)
                  if (out.objectiveId) setCreated(out.objectiveId)
                  await refresh()
                } catch (e) {
                  setError(e instanceof Error ? e.message : String(e))
                } finally {
                  setBusy(false)
                }
              }}
            >
              {action === "discover"
                ? t("检查官方更新")
                : action === "discard"
                  ? t("只用官方版")
                  : t("升级并保留我的改进")}
            </Button>
          ))}
        </section>
      )}
      <section aria-label={t("保留的版本")} className="space-y-3">
        <h2 className="font-medium">{t("保留的版本")}</h2>
        {data.enabled && kept.length > 0 && (
          <p className="text-sm text-muted-foreground">
            {t("切换版本会短暂中断服务，任务和文件会保留。")}
          </p>
        )}
        {kept.length === 0 && (
          <p className="text-sm text-muted-foreground">{t("还没有可以切换的旧版本。")}</p>
        )}
        {kept.map((version) => (
          <article
            key={version.id}
            aria-label={t("版本 {0}", version.label)}
            className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-surface p-4 shadow-2xs"
          >
            <div className="text-sm">
              {version.label}
              <span className="text-muted-foreground">
                {t(
                  " · {0} · 上次使用 {1}",
                  t(statusLabels[version.status]),
                  date(version.promotedAt)
                )}
              </span>
            </div>
            <Button
              size="sm"
              variant="outline"
              disabled={busy || !!running || !data.enabled}
              onClick={() => switchTo(version.id)}
            >
              {t("切换到这个版本")}
            </Button>
          </article>
        ))}
      </section>
      <details aria-label={t("改进历史")} className="space-y-3">
        <summary className="font-medium">{t("改进历史")}</summary>
        <ul className="space-y-2 text-sm">
          {data.versions.map((v) => (
            <li key={v.id} id={`version-${v.id}`}>
              {v.parentId && (
                <>
                  <a className="underline" href={`#version-${v.parentId}`}>
                    {label(v.parentId)}
                  </a>{" "}
                  →{" "}
                </>
              )}
              {v.label} · {t(statusLabels[v.status])}
            </li>
          ))}
        </ul>
        {data.lineage.map((c) => {
          const id = `${c.objectiveId}:${c.roundNo}`
          const parent = data.lineage.find(
            (other) => other.commit && other.commit === c.parent
          )
          const version = data.versions.find((v) => v.id === c.versionId)
          const base = data.versions.find(
            (v) => v.gitCommit === c.parent || v.sourceRevision === c.parent
          )
          return (
            <article
              key={id}
              id={`round-${id}`}
              className="space-y-2 rounded-xl border border-border bg-surface p-3 text-sm"
            >
              <strong>{t("{0} · 第 {1} 轮", c.title, c.roundNo)}</strong>
              <p>{c.request}</p>
              <p className="text-muted-foreground">
                {t("基于 ")}
                {parent ? (
                  <a
                    className="underline"
                    href={`#round-${parent.objectiveId}:${parent.roundNo}`}
                  >
                    {t("{0} · 第 {1} 轮", parent.title, parent.roundNo)}
                  </a>
                ) : base ? (
                  <a className="underline" href={`#version-${base.id}`}>
                    {base.label}
                  </a>
                ) : (
                  t("原始版本")
                )}
              </p>
              <p>
                {t(
                  "{0} · 花费约 ${1}{2}",
                  version
                    ? t(statusLabels[version.status])
                    : c.abandoned
                      ? t("已放弃")
                      : c.passed === false
                        ? t("检查没通过")
                        : c.passed
                          ? t("检查通过")
                          : c.phase === "done"
                            ? t("本轮已结束")
                            : t("进行中"),
                  (Number(c.costMicros) / 1e6).toFixed(2),
                  c.unknownCosts > 0 ? t("（部分未计入）") : ""
                )}
              </p>
              {c.phase === "done" && c.commit && (
                <SourceReview id={c.objectiveId} roundNo={c.roundNo} />
              )}
              {c.phase === "done" && c.commit && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => {
                    setCreated("")
                    setFork({
                      id: c.objectiveId,
                      roundNo: c.roundNo,
                      note: c.request,
                      requestId: crypto.randomUUID(),
                    })
                  }}
                >
                  {t("从这一版继续改")}
                </Button>
              )}
              {fork?.id === c.objectiveId && fork.roundNo === c.roundNo && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault()
                    void submitFork()
                  }}
                  className="space-y-2"
                >
                  <label className="block">
                    {t("想怎么改")}
                    <textarea
                      className="block w-full rounded border p-2"
                      required
                      maxLength={4000}
                      value={fork.note}
                      onChange={(e) => setFork({ ...fork, note: e.target.value })}
                    />
                  </label>
                  <Button type="submit" disabled={busy || !fork.note.trim()}>
                    {t("开始改进")}
                  </Button>
                </form>
              )}
            </article>
          )
        })}
        {created && (
          <p role="status">
            {t("已开始新的改进。")}
            <a className="underline" href="/improvements">
              {t("查看改进")}
            </a>
          </p>
        )}
      </details>
      <section aria-label={t("切换记录")} className="space-y-2">
        <h2 className="font-medium">{t("切换记录")}</h2>
        {data.deployments.length === 0 && (
          <p className="text-sm text-muted-foreground">{t("还没有切换过。")}</p>
        )}
        <ul className="space-y-2 text-sm">
          {data.deployments.map((item) => (
            <li key={item.id} className="rounded-xl border border-border p-3">
              <span>
                {date(item.startedAt)} · {t(actionLabels[item.action])}：
                {label(item.fromVersionId)} → {label(item.toVersionId)} ·{" "}
                {t(deploymentLabels[item.status])}
              </span>
              {item.reason && (
                <p className="mt-1 text-xs text-muted-foreground">
                  {t("原因：{0}", item.reason)}
                </p>
              )}
            </li>
          ))}
        </ul>
      </section>
    </PageLayout>
  )
}
