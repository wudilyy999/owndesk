import Link from "next/link"
import { headers } from "next/headers"
import { redirect } from "next/navigation"
import { getT, getLocale } from "@/lib/i18n/server"
import { PageLayout, EmptyState } from "@/components/page-header"
import { requireOwner } from "@/lib/auth"
import { HttpError } from "@/lib/errors"
import { correctionHistory, sourceArtifact } from "@/lib/evolution/corrections"
import { csvData } from "@/lib/evolution/correction-rules"
import { evolutionEnabled } from "@/lib/evolution/store"
import { Button } from "@/components/ui/button"
import { CorrectionForm } from "./form"
import { describeRule } from "./label"
import { undoCorrection } from "./actions"

const download = (artifact: string, rule: string) =>
  "/api/artifacts/" +
  encodeURIComponent(artifact) +
  "/revisions?rule=" +
  encodeURIComponent(rule)
const link = "text-sm text-primary hover:underline"
export default async function Corrections({
  searchParams,
}: {
  searchParams: Promise<{ artifact?: string; error?: string }>
}) {
  const owner = await requireOwner(await headers()).catch((e) => {
    if (e instanceof HttpError && e.status === 401) redirect("/login")
    throw e
  })
  const { artifact, error } = await searchParams
  const current = typeof artifact === "string" ? artifact : undefined
  const [enabled, t, locale, history] = await Promise.all([
    evolutionEnabled(),
    getT(),
    getLocale(),
    correctionHistory(owner.userId, current),
  ])
  let source, header, problem
  if (current) {
    try {
      source = await sourceArtifact(owner.userId, current)
      if (/\.csv$/i.test(source.name)) header = csvData(source.text).header
    } catch (e) {
      if (e instanceof HttpError) problem = e.message
      else throw e
    }
  }
  const date = new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: owner.timeZone,
  })
  return (
    <PageLayout
      title={t(current ? "更正成果" : "个人做法")}
      description={t(
        current
          ? "原件始终保留。预览后可另存修订版。"
          : "查看从成果学到的做法，以及之后的交付是否符合要求。"
      )}
      actions={
        current && (
          <Link href="/corrections" className={link}>
            {t("查看全部做法")}
          </Link>
        )
      }
    >
      {(problem || error) && (
        <p role="alert" className="text-destructive">
          {t(problem || error!)}
        </p>
      )}
      {source && !problem && (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <a
              href={"/api/artifacts/" + source.id}
              className="font-medium break-all hover:underline"
            >
              {source.name}
            </a>
            <Link className={link} href={"/tasks?task=" + source.task}>
              {t("查看任务")}
            </Link>
          </div>
          <pre
            className="max-h-56 overflow-auto rounded-xl bg-elevated p-4 text-xs leading-6"
            tabIndex={0}
          >
            {source.text.slice(0, 4000)}
          </pre>
          <CorrectionForm
            key={source.id}
            artifact={source.id}
            header={header}
            enabled={enabled}
          />
        </section>
      )}
      <section id="history" className="space-y-4">
        <h2 className="text-lg font-semibold">{t("修订与复验记录")}</h2>
        {!history.length && (
          <EmptyState title={t("还没有更正记录")}>
            {t("在已完成的任务中，打开 CSV、TXT 或 Markdown 成果旁的“更正”。")}
          </EmptyState>
        )}
        {history.map((r) => {
          const matched = r.checks.filter((c) => c.outcome === "matched").length,
            recurred = r.checks.filter((c) => c.outcome === "recurred").length
          return (
            <article
              key={r.id}
              className="card space-y-3 text-sm [overflow-wrap:anywhere]"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-3">
                <h3 className="font-semibold">
                  {r.agent} · {r.file_name}
                </h3>
                <span className="text-xs text-muted-foreground">
                  {date.format(r.created_at)} ·{" "}
                  {t(
                    r.revoked_at
                      ? "已撤销"
                      : !r.recurring
                        ? "仅本次"
                        : enabled
                          ? "长期生效"
                          : "已暂停"
                  )}
                </span>
              </div>
              <p>{describeRule(r.rule, t)}</p>
              <p className="text-muted-foreground">{t("原件修改 {0} 处", r.changes)}</p>
              {r.recurring && (
                <>
                  <p>
                    {t(
                      "合成复验：修订前 {0}/2，修订后 {1}/2（含独立留出案例）",
                      r.before,
                      r.after
                    )}
                  </p>
                  <p>
                    {t(
                      "后续交付：符合 {0} 次，复发 {1} 次，待核验 {2} 次",
                      matched,
                      recurred,
                      r.checks.length - matched - recurred
                    )}
                  </p>
                  {r.checks.length > 0 && (
                    <ul className="space-y-2">
                      {r.checks.map((c) => (
                        <li key={c.artifact} className="flex flex-wrap gap-3">
                          <a className={link} href={"/api/artifacts/" + c.artifact}>
                            {date.format(new Date(c.at))} ·{" "}
                            {t(
                              c.outcome === "matched"
                                ? "符合做法"
                                : c.outcome === "recurred"
                                  ? "再次出现"
                                  : "待核验"
                            )}
                          </a>
                          {!r.revoked_at && c.outcome === "recurred" && (
                            <a className={link} href={download(c.artifact, r.id)}>
                              {t("下载本次修复")}
                            </a>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              )}
              <div className="flex flex-wrap items-center gap-3">
                <a className={link} href={"/api/artifacts/" + r.artifact_id}>
                  {t("下载原文件")}
                </a>
                {!r.revoked_at && (
                  <>
                    <a className={link} href={download(r.artifact_id, r.id)}>
                      {t("下载修订版")}
                    </a>
                    <form action={undoCorrection.bind(null, r.id)}>
                      <Button size="sm" type="submit" variant="outline">
                        {t(r.recurring ? "撤销做法" : "撤销修订")}
                      </Button>
                    </form>
                  </>
                )}
              </div>
            </article>
          )
        })}
      </section>
    </PageLayout>
  )
}
