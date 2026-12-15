"use client"
import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import type { ConnectionReference } from "@/lib/connection-schema"
import { translateMessage, useT } from "@/lib/i18n/client"
type View = ConnectionReference & { kind: string; enabled: boolean; authorized: boolean }
const field = "block space-y-1.5"
const caption = "block text-muted-foreground"

export function Connections() {
  const t = useT()
  const [editing, setEditing] = useState<string | null>(null)
  const [rows, setRows] = useState<View[]>([]),
    [name, setName] = useState(""),
    [kind, setKind] = useState("mcp_http"),
    [endpoint, setEndpoint] = useState(""),
    [allowLoopback, setAllowLoopback] = useState(false),
    [bearer, setBearer] = useState(""),
    [command, setCommand] = useState(""),
    [args, setArgs] = useState("[]"),
    [environment, setEnvironment] = useState("{}"),
    [clientId, setClientId] = useState(""),
    [clientSecret, setClientSecret] = useState(""),
    [authorizationUrl, setAuthorizationUrl] = useState(""),
    [tokenUrl, setTokenUrl] = useState(""),
    [scope, setScope] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("")
  const refresh = async () => {
    const response = await fetch("/api/connections")
    const result = await response.json()
    if (!response.ok) throw new Error(translateMessage(result.error))
    setRows(result)
  }
  useEffect(() => {
    refresh().catch((cause) => setError(String(cause)))
  }, [])
  function resetForm() {
    setEditing(null)
    setName("")
    setKind("mcp_http")
    setEndpoint("")
    setAllowLoopback(false)
    setBearer("")
    setCommand("")
    setArgs("[]")
    setEnvironment("{}")
    setClientId("")
    setClientSecret("")
    setAuthorizationUrl("")
    setTokenUrl("")
    setScope("")
    setError("")
  }
  async function post(url: string, body: unknown) {
    setBusy(true)
    setError("")
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      })
      const result = await response.json()
      if (!response.ok) throw new Error(translateMessage(result.error))
      await refresh()
      if (result.url) location.assign(result.url)
      return true
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
      return false
    } finally {
      setBusy(false)
    }
  }
  return (
    <section id="connections" className="card space-y-4">
      <h2 className="text-[17px] font-semibold">{t("应用连接")}</h2>
      <p className="text-sm text-muted-foreground">
        {t("连上 Gmail、日历或其他应用后，助手就能在任务里读写它们。")}
      </p>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <form
        className="grid gap-3 rounded-xl bg-elevated/40 p-4 text-sm sm:grid-cols-2"
        onSubmit={(event) => {
          event.preventDefault()
          void (async () => {
            try {
              const config =
                kind === "google"
                  ? { kind, clientId, clientSecret }
                  : kind === "mcp_stdio"
                    ? {
                        kind,
                        command,
                        args: JSON.parse(args),
                        env: JSON.parse(environment),
                      }
                    : {
                        kind,
                        url: endpoint,
                        allowLoopback,
                        ...(bearer ? { bearer } : {}),
                        ...(authorizationUrl
                          ? {
                              oauth: {
                                authorizationUrl,
                                tokenUrl,
                                clientId,
                                clientSecret,
                                scope,
                              },
                            }
                          : {}),
                      }
              if (
                await post("/api/connections", {
                  ...(editing ? { id: editing } : {}),
                  name,
                  config,
                })
              ) {
                resetForm()
              }
            } catch (cause) {
              setError(String(cause))
            }
          })()
        }}
      >
        <label className={field}>
          <span className={caption}>{t("连接名称")}</span>
          <Input
            required
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        <label className={field}>
          <span className={caption}>{t("连接类型")}</span>
          <select
            value={kind}
            onChange={(event) => setKind(event.target.value)}
            className="w-full"
          >
            <option value="mcp_http">{t("远程 MCP")}</option>
            <option value="mcp_stdio">{t("本机 MCP")}</option>
            <option value="google">{t("Google 邮箱与日历")}</option>
          </select>
        </label>
        {kind === "mcp_http" && (
          <>
            <label className={field}>
              <span className={caption}>{t("MCP 地址")}</span>
              <Input
                required
                type="url"
                value={endpoint}
                onChange={(event) => setEndpoint(event.target.value)}
              />
            </label>
            <label className={field}>
              <span className={caption}>{t("访问令牌（可选）")}</span>
              <Input
                type="password"
                autoComplete="off"
                value={bearer}
                onChange={(event) => setBearer(event.target.value)}
              />
            </label>
            <label className="flex items-start gap-2 sm:col-span-2">
              <input
                type="checkbox"
                className="mt-1"
                checked={allowLoopback}
                onChange={(event) => setAllowLoopback(event.target.checked)}
              />
              <span className="text-muted-foreground">
                {t(
                  "允许此连接访问本机回环地址（仅 localhost、127.0.0.1、::1；请确认服务可信）"
                )}
              </span>
            </label>
            <details className="rounded-xl border border-border/80 px-4 py-3 open:space-y-3 sm:col-span-2">
              <summary className="font-medium">{t("OAuth（可选）")}</summary>
              <label className={field}>
                <span className={caption}>{t("授权地址")}</span>
                <Input
                  type="url"
                  value={authorizationUrl}
                  onChange={(event) => setAuthorizationUrl(event.target.value)}
                />
              </label>
              <label className={field}>
                <span className={caption}>{t("令牌地址")}</span>
                <Input
                  type="url"
                  value={tokenUrl}
                  onChange={(event) => setTokenUrl(event.target.value)}
                />
              </label>
              <label className={field}>
                <span className={caption}>{t("权限范围")}</span>
                <Input value={scope} onChange={(event) => setScope(event.target.value)} />
              </label>
            </details>
          </>
        )}
        {kind === "mcp_stdio" && (
          <>
            <label className={field}>
              <span className={caption}>{t("启动程序")}</span>
              <Input
                required
                value={command}
                onChange={(event) => setCommand(event.target.value)}
              />
            </label>
            <label className={field}>
              <span className={caption}>{t("参数（JSON 数组）")}</span>
              <Input value={args} onChange={(event) => setArgs(event.target.value)} />
            </label>
            <label className={field}>
              <span className={caption}>{t("环境变量（JSON）")}</span>
              <Textarea
                value={environment}
                onChange={(event) => setEnvironment(event.target.value)}
              />
            </label>
          </>
        )}
        {(kind === "google" || authorizationUrl) && (
          <>
            <label className={field}>
              <span className={caption}>OAuth Client ID</span>
              <Input
                required
                value={clientId}
                onChange={(event) => setClientId(event.target.value)}
              />
            </label>
            <label className={field}>
              <span className={caption}>OAuth Client Secret</span>
              <Input
                type="password"
                autoComplete="off"
                required={kind === "google"}
                value={clientSecret}
                onChange={(event) => setClientSecret(event.target.value)}
              />
            </label>
          </>
        )}
        <div className="flex flex-wrap gap-2 sm:col-span-2">
          <Button disabled={busy} type="submit">
            {editing ? t("替换连接配置") : t("保存连接")}
          </Button>
          {editing && (
            <Button disabled={busy} type="button" variant="outline" onClick={resetForm}>
              {t("取消重新配置")}
            </Button>
          )}
        </div>
      </form>
      {rows.map((row) => (
        <article
          key={row.id}
          className="space-y-3 rounded-xl border border-border/80 p-4"
        >
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-medium">{row.name}</p>
            <span
              className={
                row.enabled
                  ? "rounded-full bg-ok/10 px-2 py-0.5 text-xs text-ok"
                  : "rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground"
              }
            >
              {row.enabled ? t("已启用") : t("已停用")}
            </span>
            <span className="text-xs text-muted-foreground">
              {t("{0} 个工具", row.tools.length)}
            </span>
          </div>
          <p className="text-xs break-all text-muted-foreground">
            {t(
              "OAuth 回调地址：{0}/api/connections/{1}",
              typeof location === "undefined" ? "" : location.origin,
              row.id
            )}
            /oauth
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => {
                resetForm()
                setEditing(row.id)
                setName(row.name)
                setKind(row.kind)
                document.getElementById("connections")?.scrollIntoView()
              }}
            >
              {t("重新配置")}
            </Button>
            {["discover", "authorize", "disconnect", "delete"].map((action, index) => (
              <Button
                key={action}
                size="sm"
                variant="outline"
                disabled={busy || (action === "authorize" && row.kind === "mcp_stdio")}
                onClick={async () => {
                  if (
                    (await post(`/api/connections/${row.id}`, { action })) &&
                    action === "delete" &&
                    editing === row.id
                  )
                    resetForm()
                }}
              >
                {[t("发现工具"), t("授权登录"), t("断开"), t("删除")][index]}
              </Button>
            ))}
            <Button
              size="sm"
              disabled={busy}
              onClick={() =>
                void post(`/api/connections/${row.id}`, {
                  action: "enable",
                  enabled: !row.enabled,
                })
              }
            >
              {row.enabled ? t("停用") : t("启用")}
            </Button>
          </div>
          {row.kind === "google" && (
            <p className="text-sm text-muted-foreground">
              {t(
                "可读取邮件附件、保存 Gmail 草稿、管理全天与重复日程。已有连接请重新授权登录、发现工具，再到原项目恢复跟进。"
              )}
            </p>
          )}
          <details>
            <summary className="text-xs text-muted-foreground">
              {t("查看工具和参数")}
            </summary>
            <pre className="mt-2 max-h-64 overflow-auto rounded-lg bg-elevated/60 p-3 text-xs break-all whitespace-pre-wrap">
              {JSON.stringify(row.tools, null, 2)}
            </pre>
          </details>
        </article>
      ))}
    </section>
  )
}
