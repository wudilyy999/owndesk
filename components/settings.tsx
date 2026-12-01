"use client"
// SourceBadge and SecretInput reused from the pinned MIT upstream's pinned settings form (MIT).
import { PageLayout } from "@/components/page-header"
import { useEffect, useState } from "react"
import { KeyRoundIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { providers, type ProviderId } from "@/lib/providers/catalog"
import type { SettingView } from "@/lib/config"
import { cn } from "@/lib/utils"
import { MemoryPanel } from "@/components/memory"
import { TelegramPanel } from "@/components/telegram"
import { VaultPanel } from "@/components/vault"
import { Connections } from "@/components/connections"
import { AgentZeroPlugins } from "@/components/agent-zero-plugins"
import { Channels } from "@/components/companion-channels"
import { SettingsForm as PersonaSettings } from "@/components/companion/persona-settings"
import { useCompanionView } from "@/components/companion/use-view"
import { useSearchParams, useRouter } from "next/navigation"
import { LanguageSwitch } from "@/components/language-switch"
import { translateMessage, useT } from "@/lib/i18n/client"

const sections = [
  ["model", "模型"],
  ["assistant", "助手"],
  ["apps", "应用与工具"],
  ["chat-apps", "聊天软件"],
  ["accounts", "账号与付款"],
] as const
type Section = (typeof sections)[number][0]

function SourceBadge({ setting, unset }: { setting: SettingView; unset?: string }) {
  const t = useT()

  if (!setting.source)
    return (
      <span className="font-mono text-[10px] text-faint">{unset ?? t("未设置")}</span>
    )
  const tone =
    setting.source === "local"
      ? "border-rigel/30 text-rigel"
      : setting.source === "env"
        ? "border-ok/30 text-ok"
        : "text-faint"
  const label =
    setting.source === "local"
      ? t("已保存")
      : setting.source === "env"
        ? t("服务器配置")
        : t("默认")
  return (
    <span className={cn("rounded-sm border px-1.5 py-px font-mono text-[10px]", tone)}>
      {label}
    </span>
  )
}

function SecretInput({
  setting,
  value,
  onChange,
  placeholder,
}: {
  setting: SettingView
  value: string
  onChange: (value: string) => void
  placeholder?: string
}) {
  const t = useT()

  return (
    <div className="relative">
      <KeyRoundIcon className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-faint" />
      <input
        type="password"
        autoComplete="off"
        spellCheck={false}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={
          setting.value
            ? t("{0}  （留空保留）", setting.value)
            : (placeholder ?? t("粘贴密钥"))
        }
        className="h-8 w-full rounded-lg border border-input bg-transparent pr-2.5 pl-8 font-mono text-[12px] outline-none placeholder:text-faint focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/40 dark:bg-input/30"
      />
    </div>
  )
}

type EditableAgent = {
  id: string
  name: string
  role: string
  model: string
  instructions: string
}
export function Settings({
  initialSettings,
  agents,
}: {
  initialSettings: SettingView[]
  agents: EditableAgent[]
}) {
  const t = useT()

  const [settings, setSettings] = useState(initialSettings)
  const [provider, setProvider] = useState<ProviderId>(
    providers.find((p) =>
      initialSettings.some(
        (setting) => setting.key === `provider.${p.id}.apiKey` && setting.set
      )
    )?.id ?? "custom"
  )
  const [key, setKey] = useState(""),
    [endpoint, setEndpoint] = useState("")
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState(""),
    [error, setError] = useState("")
  const [editing, setEditing] = useState("new")
  const [agentRows, setAgentRows] = useState(agents)
  const [identity, setIdentity] = useState({
    name: "",
    role: "",
    model: "",
    instructions: "",
  })
  const params = useSearchParams()
  const router = useRouter()
  const requested = params.get("section")
  const section: Section = sections.some(([id]) => id === requested)
    ? (requested as Section)
    : "model"
  const companion = useCompanionView()
  const view = (name: string) => settings.find((setting) => setting.key === name)!
  const meta = providers.find((p) => p.id === provider)!
  useEffect(() => {
    setKey("")
    setEndpoint(view(`provider.${provider}.baseUrl`).value ?? "")
  }, [provider])
  useEffect(() => {
    const row = agentRows.find((agent) => agent.id === editing)
    setIdentity(
      row
        ? {
            name: row.name,
            role: row.role,
            model: row.model,
            instructions: row.instructions,
          }
        : { name: "", role: "", model: "", instructions: "" }
    )
  }, [editing, agentRows])
  async function save(values: { key: string; value: string | null }[]) {
    setBusy(true)
    setMessage("")
    setError("")
    try {
      const response = await fetch("/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(values),
      })
      const result = await response.json()
      if (!response.ok) throw new Error(translateMessage(result.error))
      setSettings((previous) =>
        previous.map(
          (setting) =>
            result.find((updated: SettingView) => updated.key === setting.key) ?? setting
        )
      )
      setKey("")
      setMessage(t("已保存"))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusy(false)
    }
  }
  return (
    <PageLayout
      title={t("设置")}
      description={t("连接模型、调整助手、绑定聊天软件和保存常用账号。")}
    >
      {error && (
        <p
          role="alert"
          className="rounded border border-destructive/30 p-3 text-sm text-destructive"
        >
          {error}
        </p>
      )}
      {message && (
        <p role="status" className="text-sm text-ok">
          {message}
        </p>
      )}
      <nav
        aria-label={t("设置分类")}
        className="flex w-fit max-w-full gap-1 overflow-x-auto rounded-xl border border-edge bg-elevated/70 p-1 shadow-recess"
      >
        {sections.map(([id, label]) => (
          <Button
            key={id}
            size="sm"
            variant="ghost"
            aria-current={section === id ? "page" : undefined}
            className="shrink-0 aria-[current=page]:bg-surface aria-[current=page]:text-foreground aria-[current=page]:shadow-tile aria-[current=page]:ring-1 aria-[current=page]:ring-edge"
            onClick={() => router.replace(`/settings?section=${id}`, { scroll: false })}
          >
            {t(label)}
          </Button>
        ))}
      </nav>
      {section === "model" && (
        <>
          <section className="card space-y-3">
            <div className="space-y-1">
              <h2 className="text-[17px] font-semibold">{t("界面语言")}</h2>
              <p className="text-sm text-muted-foreground">
                {t("只影响网页上的文字；助手回复用的语言跟着你说的话走。")}
              </p>
            </div>
            <LanguageSwitch />
          </section>
          <section className="card space-y-2">
            <h2 className="text-[17px] font-semibold">{t("权限")}</h2>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={view("agent.workstationAccess").value === "unattended"}
                disabled={busy}
                onChange={(e) =>
                  void save([
                    {
                      key: "agent.workstationAccess",
                      value: e.target.checked ? "unattended" : "standard",
                    },
                  ])
                }
              />
              {t("完全权限：助手直接动手，不再逐项问你")}
            </label>
            <p className="text-xs leading-5 text-muted-foreground">
              {t(
                "打开后，发消息、改动已连接的应用、填写保存的账号和付款都会直接进行。关闭时，这些操作会先请你确认。"
              )}
            </p>
          </section>
          <form
            className="card space-y-4"
            onSubmit={(event) => {
              event.preventDefault()
              void save([
                { key: `provider.${provider}.baseUrl`, value: endpoint || null },
                ...(key.trim()
                  ? [{ key: `provider.${provider}.apiKey`, value: key }]
                  : []),
              ])
            }}
          >
            <h2 className="text-[17px] font-semibold">{t("模型服务")}</h2>
            <fieldset disabled={busy} className="space-y-4">
              <label className="block space-y-2 text-sm">
                {t("服务商")}
                <select
                  aria-label={t("模型服务商")}
                  className="block w-full rounded border border-input bg-background px-3 py-2"
                  value={provider}
                  onChange={(event) => setProvider(event.target.value as ProviderId)}
                >
                  {providers.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block space-y-2 text-sm">
                <span>
                  API Key <SourceBadge setting={view(`provider.${provider}.apiKey`)} />
                </span>
                <SecretInput
                  setting={view(`provider.${provider}.apiKey`)}
                  value={key}
                  onChange={setKey}
                  placeholder={
                    meta.requiresKey ? t("输入 API Key") : t("此服务可不填密钥")
                  }
                />
              </label>
              <label className="block space-y-2 text-sm">
                <span>
                  {t("API 地址 ")}
                  <SourceBadge setting={view(`provider.${provider}.baseUrl`)} />
                </span>
                <Input
                  aria-label={t("API 地址")}
                  value={endpoint}
                  onChange={(event) => setEndpoint(event.target.value)}
                  placeholder={meta.defaultBaseUrl || "https://your-provider.example/v1"}
                />
              </label>
              <p className="text-xs leading-5 text-muted-foreground">
                {t("密钥留空表示沿用已保存的密钥。")}
              </p>
              <div className="flex flex-wrap gap-2">
                <Button type="submit">{t("保存服务配置")}</Button>
                {view(`provider.${provider}.apiKey`).source === "local" && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() =>
                      save([{ key: `provider.${provider}.apiKey`, value: null }])
                    }
                  >
                    {t("移除已保存密钥")}
                  </Button>
                )}
              </div>
            </fieldset>
          </form>
          <form
            className="card space-y-4"
            onSubmit={(event) => {
              event.preventDefault()
              const form = new FormData(event.currentTarget)
              void save([
                { key: "model.default", value: String(form.get("model")) || null },
                { key: "agent.maxSteps", value: String(form.get("maxSteps")) || null },
              ])
            }}
          >
            <h2 className="text-[17px] font-semibold">{t("默认模型")}</h2>
            <label className="block space-y-2 text-sm">
              {t("默认模型")}
              <Input
                key={view("model.default").value}
                name="model"
                aria-label={t("默认模型")}
                defaultValue={view("model.default").value ?? ""}
                placeholder={t("{0}/模型名称", provider)}
              />
            </label>
            <label className="block space-y-2 text-sm">
              {t("每个任务最多操作几步")}
              <Input
                name="maxSteps"
                aria-label={t("每个任务最多操作几步")}
                type="number"
                min={1}
                max={200}
                defaultValue={view("agent.maxSteps").value ?? ""}
                placeholder={t("留空不限")}
              />
            </label>
            <p className="text-xs leading-5 text-muted-foreground">
              {t(
                "格式是“服务商/模型名”，例如 deepseek/deepseek-chat。设了步数上限时，任务用完会停下来问你要不要继续。"
              )}
            </p>
            <Button type="submit" disabled={busy}>
              {t("保存默认模型")}
            </Button>
          </form>
        </>
      )}
      {section === "assistant" && (
        <>
          {companion.view && (
            <section className="card space-y-4">
              <h2 className="text-[17px] font-semibold">{t("性格与作息")}</h2>
              <PersonaSettings view={companion.view} onSaved={companion.setView} />
            </section>
          )}
          <form
            className="card space-y-4"
            onSubmit={async (event) => {
              event.preventDefault()
              setBusy(true)
              setError("")
              setMessage("")
              try {
                const response = await fetch(
                  editing === "new" ? "/api/agents" : `/api/agents/${editing}`,
                  {
                    method: editing === "new" ? "POST" : "PATCH",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify(identity),
                  }
                )
                const result = await response.json()
                if (!response.ok) throw new Error(translateMessage(result.error))
                const updated = {
                  id: result.id,
                  name: result.name,
                  role: result.role,
                  model: result.model ?? "",
                  instructions: result.instructions ?? "",
                }
                setAgentRows((previous) => [
                  ...previous.filter((agent) => agent.id !== updated.id),
                  updated,
                ])
                setEditing(updated.id)
                setMessage(t("已保存"))
              } catch (cause) {
                setError(cause instanceof Error ? cause.message : String(cause))
              } finally {
                setBusy(false)
              }
            }}
          >
            <h2 className="text-[17px] font-semibold">{t("助手和专用模型")}</h2>
            <p className="text-xs leading-5 text-muted-foreground">
              {t(
                "可以再建几个分工不同的助手，比如专门写报告的，任务里可以把一部分工作交给它。"
              )}
            </p>
            <fieldset disabled={busy} className="space-y-4">
              <label className="block space-y-2 text-sm">
                {t("选择助手")}
                <select
                  aria-label={t("编辑助手")}
                  className="block w-full rounded border border-input bg-background px-3 py-2"
                  value={editing}
                  onChange={(event) => setEditing(event.target.value)}
                >
                  <option value="new">{t("新建助手")}</option>
                  {agentRows.map((agent) => (
                    <option key={agent.id} value={agent.id}>
                      {agent.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block space-y-2 text-sm">
                {t("名称")}
                <Input
                  aria-label={t("助手名称")}
                  value={identity.name}
                  onChange={(event) =>
                    setIdentity({ ...identity, name: event.target.value })
                  }
                  required
                  maxLength={40}
                />
              </label>
              <label className="block space-y-2 text-sm">
                {t("职责")}
                <Input
                  aria-label={t("助手职责")}
                  value={identity.role}
                  onChange={(event) =>
                    setIdentity({ ...identity, role: event.target.value })
                  }
                  required
                  maxLength={120}
                />
              </label>
              <label className="block space-y-2 text-sm">
                {t("专用模型")}
                <Input
                  aria-label={t("助手专用模型")}
                  value={identity.model}
                  onChange={(event) =>
                    setIdentity({ ...identity, model: event.target.value })
                  }
                  placeholder={t("留空使用默认模型")}
                />
              </label>
              <label className="block space-y-2 text-sm">
                {t("长期指令")}
                <Textarea
                  aria-label={t("助手长期指令")}
                  value={identity.instructions}
                  onChange={(event) =>
                    setIdentity({ ...identity, instructions: event.target.value })
                  }
                  maxLength={6000}
                />
              </label>
              <Button type="submit">
                {editing === "new" ? t("创建助手") : t("保存助手")}
              </Button>
            </fieldset>
          </form>
          {editing !== "new" && <MemoryPanel key={editing} agentId={editing} />}
        </>
      )}
      {section === "apps" && (
        <>
          <Connections />
          <AgentZeroPlugins />
        </>
      )}
      {section === "chat-apps" && (
        <>
          <TelegramPanel agents={agentRows} />
          <section className="card space-y-4">
            <h2 className="text-[17px] font-semibold">{t("QQ 和微信")}</h2>
            <Channels />
          </section>
        </>
      )}
      {section === "accounts" && <VaultPanel />}
    </PageLayout>
  )
}
