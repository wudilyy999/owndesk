"use client"

import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import type { AgentZeroPluginInstallation } from "@/lib/agent-zero"
import { translateMessage, useT } from "@/lib/i18n/client"

type CatalogEntry = {
  id: string
  title: string
  description: string
  repository: string
  commit: string | null
  tags: string[]
}
const endpoint = "/api/plugins/agent-zero"
const displayText = (value: string) =>
  translateMessage(value).replace(/Agent\s*Zero/gi, translateMessage("原平台"))

export function AgentZeroPlugins() {
  const t = useT()

  const [installed, setInstalled] = useState<AgentZeroPluginInstallation[]>([])
  const [catalog, setCatalog] = useState<CatalogEntry[] | null>(null)
  const [search, setSearch] = useState("")
  const [repository, setRepository] = useState("")
  const [ref, setRef] = useState("HEAD")
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [secretName, setSecretName] = useState<Record<string, string>>({})
  const [secretValue, setSecretValue] = useState<Record<string, string>>({})
  const [agents, setAgents] = useState<{ id: string; name: string }[]>([])
  const [panel, setPanel] = useState<{
    plugin: string
    path: string
    commit: string
  } | null>(null)
  const [panelAgent, setPanelAgent] = useState("")
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState("")
  const [error, setError] = useState("")
  const [notice, setNotice] = useState("")

  useEffect(() => {
    let live = true
    void (async () => {
      try {
        const agentResponse = await fetch("/api/agents", { cache: "no-store" })
        if (!agentResponse.ok) throw new Error(t("无法读取助手列表"))
        const agentList = await agentResponse.json()
        if (live) {
          setAgents(agentList)
          setPanelAgent(agentList[0]?.id ?? "")
        }
        const response = await fetch(endpoint, { cache: "no-store" })
        const body = await response.json()
        if (!response.ok) throw new Error(translateMessage(body.error))
        if (live) setInstalled(body)
      } catch (cause) {
        if (live) setError(cause instanceof Error ? cause.message : String(cause))
      } finally {
        if (live) setLoading(false)
      }
    })()
    return () => {
      live = false
    }
  }, [t])

  useEffect(() => {
    const close = (event: MessageEvent) => {
      if (event.origin === location.origin && event.data?.type === "owndesk-plugin-close")
        setPanel(null)
    }
    window.addEventListener("message", close)
    return () => window.removeEventListener("message", close)
  }, [])

  async function browse() {
    setBusy("catalog")
    setError("")
    try {
      const response = await fetch(`${endpoint}?catalog=1`, { cache: "no-store" })
      const body = await response.json()
      if (!response.ok) throw new Error(translateMessage(body.error))
      setCatalog(body)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusy("")
    }
  }

  async function mutate(
    method: "POST" | "PATCH" | "DELETE",
    input: unknown,
    key: string
  ) {
    setBusy(key)
    setError("")
    setNotice("")
    try {
      const response = await fetch(endpoint, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          method === "POST"
            ? {
                ...(input as Record<string, unknown>),
                agentId: panelAgent,
                requestId: crypto.randomUUID(),
              }
            : input
        ),
      })
      const body = await response.json()
      if (!response.ok) throw new Error(translateMessage(body.error))
      setInstalled(body)
      setNotice(
        method === "DELETE"
          ? t("插件已卸载，数据已保留。")
          : method === "POST"
            ? t("插件已安装并完成初始化。新插件可在检查配置后启用。")
            : t("配置已保存。新任务使用新配置，已受理任务保留原版本与配置。")
      )
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusy("")
    }
  }

  async function operate(
    plugin: string,
    kind: "hook" | "script" | "service" | "prepare",
    entry: string,
    method?: string
  ) {
    setBusy(plugin)
    setError("")
    setNotice("")
    try {
      const response = await fetch(`${endpoint}/operation`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          agentId: panelAgent,
          requestId: crypto.randomUUID(),
          operation: { plugin, kind, entry, method, input: {} },
        }),
      })
      const body = await response.json()
      if (!response.ok) throw new Error(translateMessage(body.error))
      setNotice(t("插件操作已完成：{0}", body.message))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusy("")
    }
  }

  const query = search.trim().toLowerCase()
  const matches =
    catalog?.filter((item) =>
      `${item.id} ${item.title} ${item.description} ${item.tags.join(" ")}`
        .toLowerCase()
        .includes(query)
    ) ?? []
  return (
    <section
      id="community-plugins"
      aria-labelledby="community-plugins-heading"
      className="card space-y-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="community-plugins-heading" className="text-lg font-medium">
          {t("社区插件")}
        </h2>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={!!busy}
          onClick={() => void browse()}
        >
          {busy === "catalog"
            ? t("正在获取目录…")
            : catalog
              ? t("刷新插件目录")
              : t("浏览插件目录")}
        </Button>
      </div>
      <p className="text-sm leading-6 text-muted-foreground">
        {t("从社区安装插件，给助手增加新工具。装好后先看看它能做什么，再决定是否启用。")}
      </p>
      {error && (
        <p role="alert" className="text-sm break-words text-destructive">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="text-sm text-muted-foreground">
          {notice}
        </p>
      )}
      <label className="flex items-center gap-3 text-sm">
        <span>{t("插件使用的助手")}</span>
        <select
          className="rounded-lg border border-border bg-background px-3 py-2"
          aria-label={t("插件使用的助手")}
          value={panelAgent}
          onChange={(event) => setPanelAgent(event.target.value)}
        >
          {agents.map((agent) => (
            <option key={agent.id} value={agent.id}>
              {agent.name}
            </option>
          ))}
        </select>
      </label>
      <form
        className="space-y-3"
        onSubmit={(event) => {
          event.preventDefault()
          void mutate(
            "POST",
            { repository: repository.trim(), ref: ref.trim() },
            "install"
          )
        }}
      >
        <label className="block space-y-2 text-sm">
          <span>{t("插件 GitHub 仓库")}</span>
          <Input
            aria-label={t("插件 GitHub 仓库")}
            type="url"
            required
            value={repository}
            onChange={(event) => setRepository(event.target.value)}
            placeholder="https://github.com/linkliti/a0-plugin-rg"
          />
        </label>
        <div className="flex flex-wrap items-end gap-3">
          <label className="min-w-0 flex-1 space-y-2 text-sm">
            <span>{t("版本、分支或提交")}</span>
            <Input
              aria-label={t("插件版本")}
              required
              value={ref}
              onChange={(event) => setRef(event.target.value)}
            />
          </label>
          <Button
            type="submit"
            disabled={!!busy || !panelAgent || !repository.trim() || !ref.trim()}
          >
            {busy === "install" ? t("正在安装…") : t("安装插件")}
          </Button>
        </div>
      </form>
      {catalog && (
        <div className="space-y-3 border-t border-border pt-4">
          <Input
            aria-label={t("搜索社区插件")}
            placeholder={t("搜索名称、用途或标签")}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          <p className="text-xs text-muted-foreground">
            {t(
              "社区插件目录 {0} 项，匹配 {1} 项。安装后检查具体兼容范围。",
              catalog.length,
              matches.length
            )}
          </p>
          <ul
            aria-label={t("社区插件目录")}
            className="max-h-80 divide-y divide-border overflow-y-auto"
          >
            {matches.slice(0, 30).map((item) => (
              <li key={item.id} className="flex items-start gap-3 py-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">{displayText(item.title)}</p>
                  <p className="mt-1 line-clamp-3 text-xs leading-5 break-words text-muted-foreground">
                    {displayText(item.description)}
                  </p>
                  <a
                    href={item.repository}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-1 inline-block text-xs underline underline-offset-4"
                  >
                    {t("查看源码")}
                  </a>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={
                    !!busy ||
                    !panelAgent ||
                    !item.commit ||
                    installed.some(
                      (row) =>
                        row.id === item.id &&
                        row.commit === item.commit &&
                        row.skills !== undefined &&
                        row.runtime === 3
                    )
                  }
                  onClick={() =>
                    void mutate(
                      "POST",
                      {
                        repository: item.repository,
                        ref: item.commit,
                        expectedName: item.id,
                      },
                      item.id
                    )
                  }
                >
                  {!item.commit
                    ? t("索引缺少版本")
                    : busy === item.id
                      ? t("安装中…")
                      : installed.some(
                            (row) =>
                              row.id === item.id &&
                              row.commit === item.commit &&
                              row.skills !== undefined &&
                              row.runtime === 3
                          )
                        ? t("已安装")
                        : t("安装")}
                </Button>
              </li>
            ))}
          </ul>
          {matches.length > 30 && (
            <p className="text-xs text-muted-foreground">
              {t("当前显示前 30 项，输入更具体的关键词缩小范围。")}
            </p>
          )}
        </div>
      )}
      {panel && (
        <div className="space-y-3 rounded-xl border border-border p-3">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-sm font-medium">{panel.plugin}</span>
            <select
              className="rounded-lg border border-border bg-background px-3 py-2 text-sm"
              aria-label={t("插件使用的助手")}
              value={panelAgent}
              onChange={(event) => setPanelAgent(event.target.value)}
            >
              {agents.map((agent) => (
                <option key={agent.id} value={agent.id}>
                  {agent.name}
                </option>
              ))}
            </select>
            <Button size="sm" variant="outline" onClick={() => setPanel(null)}>
              {t("关闭面板")}
            </Button>
          </div>
          {panelAgent && (
            <iframe
              title={t("原插件界面")}
              className="h-[650px] w-full rounded-lg border border-border"
              src={`/plugins/${panel.plugin}/${panel.path}?agentId=${encodeURIComponent(panelAgent)}&commit=${panel.commit}`}
            />
          )}
        </div>
      )}
      <div className="space-y-4 border-t border-border pt-4">
        <h3 className="text-sm font-medium">{t("已安装插件")}</h3>
        {loading ? (
          <p className="text-sm text-muted-foreground">{t("正在读取…")}</p>
        ) : (
          !installed.length && (
            <p className="text-sm text-muted-foreground">
              {t("尚未安装。可以先试 Ripgrep Search，或从社区目录选择插件。")}
            </p>
          )
        )}
        {installed.map((item) => (
          <article key={`${item.id}:${item.commit}`} className="panel space-y-3 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <h4 className="text-sm font-medium">{displayText(item.title)}</h4>
                <p className="mt-1 font-mono text-[11px] text-muted-foreground">
                  {item.version} · {item.commit.slice(0, 12)}
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                variant={item.enabled ? "outline" : "default"}
                disabled={
                  !!busy ||
                  (!item.tools.length &&
                    !item.skills?.length &&
                    !item.uiEntries?.length &&
                    !item.hasHooks &&
                    !item.extensionPoints?.length)
                }
                onClick={() =>
                  void mutate(
                    "PATCH",
                    { id: item.id, enabled: !item.enabled, config: item.config },
                    item.id
                  )
                }
              >
                {item.enabled
                  ? t("停用")
                  : item.tools.length ||
                      item.skills?.length ||
                      item.uiEntries?.length ||
                      item.hasHooks ||
                      item.extensionPoints?.length
                    ? t("启用插件")
                    : t("需适配")}
              </Button>
            </div>
            <div className="flex justify-end">
              <Button
                size="sm"
                variant="ghost"
                disabled={!!busy || !panelAgent}
                onClick={() =>
                  void mutate(
                    "DELETE",
                    { id: item.id, agentId: panelAgent, requestId: crypto.randomUUID() },
                    item.id
                  )
                }
              >
                {t("卸载插件")}
              </Button>
            </div>
            <p className="text-sm leading-6 break-words text-muted-foreground">
              {displayText(item.description)}
            </p>
            <p className="text-xs leading-5 break-words">
              {t(
                "可调用工具：{0}。启用后仍需验证其运行依赖。",
                item.tools.join("、") || t("无 Python 工具入口")
              )}
            </p>
            {!!item.skills?.length && (
              <details className="text-xs">
                <summary>{t("技能说明（{0}）", item.skills.length)}</summary>
                <ul>
                  {item.skills.map((path) => (
                    <li className="break-all" key={path}>
                      {path}
                    </li>
                  ))}
                </ul>
              </details>
            )}
            {!!item.pythonRequirements?.length && (
              <p className="text-xs leading-5 break-words text-muted-foreground">
                {t(
                  "首次调用会自动准备 Python 依赖：{0}",
                  item.pythonRequirements.join("、")
                )}
              </p>
            )}
            <details className="rounded-lg border border-border/70 p-3">
              <summary className="cursor-pointer text-sm">
                {t("插件凭据")}
                {item.secretKeys?.length ? ` (${item.secretKeys.join(", ")})` : ""}
              </summary>
              <div className="mt-3 flex flex-wrap gap-2">
                <Input
                  aria-label={t("凭据名称")}
                  placeholder="SERVICE_API_KEY"
                  value={secretName[item.id] ?? ""}
                  onChange={(event) =>
                    setSecretName({
                      ...secretName,
                      [item.id]: event.target.value.toUpperCase(),
                    })
                  }
                />
                <Input
                  aria-label={t("凭据值")}
                  type="password"
                  value={secretValue[item.id] ?? ""}
                  onChange={(event) =>
                    setSecretValue({ ...secretValue, [item.id]: event.target.value })
                  }
                />
                <Button
                  size="sm"
                  disabled={!secretName[item.id] || !secretValue[item.id] || !!busy}
                  onClick={() => {
                    void mutate(
                      "PATCH",
                      {
                        id: item.id,
                        secrets: { [secretName[item.id]]: secretValue[item.id] },
                      },
                      item.id
                    ).then(() =>
                      setSecretValue((values) => ({ ...values, [item.id]: "" }))
                    )
                  }}
                >
                  {t("保存凭据")}
                </Button>
                {!!item.secretKeys?.length && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={!item.secretKeys.includes(secretName[item.id]) || !!busy}
                    onClick={() =>
                      void mutate(
                        "PATCH",
                        { id: item.id, secrets: { [secretName[item.id]]: null } },
                        item.id
                      )
                    }
                  >
                    {t("删除凭据")}
                  </Button>
                )}
              </div>
            </details>
            {item.enabled && (
              <div className="flex flex-wrap gap-2">
                {item.hookMethods?.includes("install") && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={!!busy || !panelAgent}
                    onClick={() => void operate(item.id, "hook", "hooks.py", "install")}
                  >
                    {t("初始化插件")}
                  </Button>
                )}
                {item.preparationEntries?.map((entry) => (
                  <Button
                    key={entry}
                    size="sm"
                    variant="outline"
                    disabled={!!busy || !panelAgent}
                    onClick={() =>
                      void operate(
                        item.id,
                        entry.endsWith(".txt") || entry.endsWith(".toml")
                          ? "prepare"
                          : "script",
                        entry
                      )
                    }
                  >
                    {t("准备依赖")} · {entry}
                  </Button>
                ))}
                {item.hookMethods?.includes("install") && (
                  <>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={!!busy || !panelAgent}
                      onClick={() =>
                        void operate(item.id, "service", "hooks.py", "start")
                      }
                    >
                      {t("启动后台服务")}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={!!busy || !panelAgent}
                      onClick={() => void operate(item.id, "service", "hooks.py", "stop")}
                    >
                      {t("停止后台服务")}
                    </Button>
                  </>
                )}
              </div>
            )}
            {!!item.uiEntries?.length && item.enabled && (
              <div className="flex flex-wrap gap-2">
                {item.uiEntries.map((entry) => (
                  <Button
                    key={entry}
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      setPanel({ plugin: item.id, path: entry, commit: item.commit })
                    }
                  >
                    {t("打开插件面板")} · {entry.replace("webui/", "")}
                  </Button>
                ))}
              </div>
            )}
            {item.unsupported.length > 0 && (
              <p className="text-xs leading-5 text-muted-foreground">
                {t("兼容范围：{0}", item.unsupported.map(displayText).join("；"))}。
              </p>
            )}
            <details className="text-sm">
              <summary className="cursor-pointer">{t("工具配置")}</summary>
              <form
                className="mt-3 space-y-3"
                onSubmit={(event) => {
                  event.preventDefault()
                  try {
                    const config = JSON.parse(
                      drafts[item.id] ?? JSON.stringify(item.config)
                    )
                    void mutate(
                      "PATCH",
                      { id: item.id, enabled: item.enabled, config },
                      item.id
                    )
                  } catch (cause) {
                    setError(cause instanceof Error ? cause.message : String(cause))
                  }
                }}
              >
                <Textarea
                  aria-label={t("{0} 工具配置", displayText(item.title))}
                  className="min-h-32 font-mono text-xs"
                  value={drafts[item.id] ?? JSON.stringify(item.config, null, 2)}
                  maxLength={8000}
                  onChange={(event) =>
                    setDrafts((previous) => ({
                      ...previous,
                      [item.id]: event.target.value,
                    }))
                  }
                />
                <p className="text-xs leading-5 text-muted-foreground">
                  {t("填写普通 JSON 参数。密码不要填在这里。")}
                </p>
                <Button type="submit" size="sm" variant="outline" disabled={!!busy}>
                  {t("保存工具配置")}
                </Button>
              </form>
            </details>
          </article>
        ))}
      </div>
    </section>
  )
}
