"use client"
// Pairing steps/token input adapted from the pinned MIT upstream components/settings/telegram-panel.tsx (MIT).
// Uses the existing settings visual language and the new durable transport status API.
import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import type { TelegramStatus } from "@/lib/telegram/state"
import { translateMessage, useLocale, useT } from "@/lib/i18n/client"

export function TelegramPanel({
  agents,
}: {
  agents: { id: string; name: string; model: string }[]
}) {
  const t = useT()
  const locale = useLocale()

  const [panel, setPanel] = useState<TelegramStatus | null>(null)
  const [token, setToken] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [rosterDraft, setRosterDraft] = useState<{
    generation: string
    agentId: string
    ids: string[]
  } | null>(null)
  const draft =
    panel &&
    rosterDraft?.generation === panel.generation &&
    rosterDraft.agentId === panel.agentId
      ? rosterDraft
      : null
  const rosterIds = draft?.ids ?? panel?.delegateAgentIds ?? []
  useEffect(() => {
    const controller = new AbortController()
    async function refresh() {
      try {
        const response = await fetch("/api/telegram", { signal: controller.signal })
        const result = await response.json()
        if (!response.ok) throw new Error(translateMessage(result.error))
        setPanel(result)
      } catch (error) {
        if (!controller.signal.aborted)
          setError(error instanceof Error ? error.message : String(error))
      }
    }
    void refresh()
    const timer = setInterval(refresh, 5000)
    return () => {
      controller.abort()
      clearInterval(timer)
    }
  }, [])
  async function change(input: Record<string, unknown>) {
    setBusy(true)
    setError("")
    try {
      const response = await fetch("/api/telegram", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      })
      const result = await response.json()
      if (!response.ok) throw new Error(translateMessage(result.error))
      setPanel(result)
      setRosterDraft(null)
      if (input.action === "token") setToken("")
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error))
    } finally {
      setBusy(false)
    }
  }
  return (
    <section aria-label={t("Telegram 远程入口")} className="card space-y-5">
      <div>
        <h2 className="text-lg font-medium">Telegram</h2>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          {t("在手机上和助手聊天、交办任务、收到结果。")}
        </p>
      </div>
      {error && (
        <p
          role="alert"
          aria-label={t("Telegram 错误")}
          className="text-sm text-destructive"
        >
          {error}
        </p>
      )}
      <form
        className="space-y-3"
        onSubmit={(event) => {
          event.preventDefault()
          void change({ action: "token", token })
        }}
      >
        <label className="block space-y-2 text-sm">
          {t("从 @BotFather 创建机器人，填入 Bot Token")}
          <input
            aria-label="Telegram Bot Token"
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={token}
            onChange={(event) => setToken(event.target.value)}
            placeholder={
              panel?.configured ? t("已配置；填写新 Token 会解除原配对") : "123456789:…"
            }
            className="block w-full rounded-lg border border-input bg-transparent px-3 py-2 font-mono text-sm"
          />
        </label>
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={busy || !token.trim()}>
            {t("保存 Telegram Token")}
          </Button>
          {panel?.configured && (
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => void change({ action: "token", token: null })}
            >
              {t("移除本地 Token 并解除配对")}
            </Button>
          )}
        </div>
      </form>
      {panel && (
        <fieldset disabled={busy} className="space-y-4">
          <p role="status" className="text-sm">
            {panel.bot
              ? t("机器人：@{0}", panel.bot.username ?? panel.bot.id)
              : panel.configured
                ? t("正在连接机器人…")
                : t("尚未配置机器人")}{" "}
            · {panel.paired ? t("已配对 {0}", panel.paired.name) : t("尚未配对")}
          </p>
          {panel.error && (
            <p
              role="alert"
              aria-label={t("Telegram 连接错误")}
              className="text-sm text-destructive"
            >
              {panel.error}
            </p>
          )}
          {panel.lastPollAt && (
            <p className="text-xs text-muted-foreground">
              {t(
                "上次收到消息检查：{0}",
                new Date(panel.lastPollAt).toLocaleString(locale)
              )}
            </p>
          )}
          {panel.configured && !panel.paired && (
            <div className="space-y-2 text-sm">
              {panel.pairCode ? (
                <>
                  <p>
                    {t("在 Telegram 私聊机器人，发送以下一次性口令（10 分钟有效）：")}
                  </p>
                  <code
                    className="block rounded bg-muted p-3 font-mono break-all"
                    aria-label={t("Telegram 配对口令")}
                  >
                    /pair {panel.pairCode}
                  </code>
                </>
              ) : (
                <p>{t("生成一次性配对口令，再从你的 Telegram 私聊机器人。")}</p>
              )}
              <Button
                type="button"
                variant="outline"
                onClick={() => void change({ action: "rotate" })}
              >
                {panel.pairCode ? t("重新生成配对口令") : t("生成配对口令")}
              </Button>
            </div>
          )}
          {panel.paired && (
            <Button
              type="button"
              variant="outline"
              onClick={() => void change({ action: "unpair" })}
            >
              {t("解除 Telegram 配对")}
            </Button>
          )}
          <label className="block space-y-2 text-sm">
            {t("在手机上对话的助手")}
            <select
              aria-label={t("Telegram 对话助手")}
              value={panel.agentId ?? ""}
              onChange={(event) =>
                void change({ action: "agent", agentId: event.target.value })
              }
              className="block w-full rounded border border-input bg-background px-3 py-2"
            >
              <option value="" disabled>
                {t("选择助手")}
              </option>
              {agents.map((agent) => (
                <option key={agent.id} value={agent.id}>
                  {agent.name}
                </option>
              ))}
            </select>
          </label>
          <form
            className="space-y-3 rounded-lg border p-3"
            aria-label={t("Telegram 交接权限")}
            onSubmit={(event) => {
              event.preventDefault()
              if (draft)
                void change({
                  action: "roster",
                  generation: draft.generation,
                  agentId: draft.agentId,
                  delegateAgentIds: draft.ids,
                })
            }}
          >
            <h3 className="text-sm font-medium">{t("手机上的任务可以交给哪些助手")}</h3>
            <p className="text-xs leading-5 text-muted-foreground">
              {t("在 Telegram 里发 /stop 可以停止正在做的任务。")}
            </p>
            <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
              {[
                ...agents.filter((agent) => agent.model !== "fixture/durable-report"),
                ...rosterIds
                  .filter(
                    (id) =>
                      !agents.some(
                        (agent) =>
                          agent.id === id && agent.model !== "fixture/durable-report"
                      )
                  )
                  .map((id) => ({ id, name: t("已删除的助手（取消勾选后保存）") })),
              ].map((agent) => (
                <label key={agent.id} className="flex items-center gap-2 break-all">
                  <input
                    type="checkbox"
                    disabled={
                      !panel.agentId ||
                      agents.find((agent) => agent.id === panel.agentId)?.model ===
                        "fixture/durable-report"
                    }
                    checked={rosterIds.includes(agent.id)}
                    onChange={(event) =>
                      setRosterDraft({
                        generation: panel.generation,
                        agentId: panel.agentId!,
                        ids: event.target.checked
                          ? [...rosterIds, agent.id]
                          : rosterIds.filter((id) => id !== agent.id),
                      })
                    }
                  />
                  {agent.name}
                </label>
              ))}
            </div>
            <Button type="submit" variant="outline" disabled={!draft}>
              {t("保存手机交接权限")}
            </Button>
            <p className="text-xs text-muted-foreground">
              {t(
                "已保存：{0}",
                panel.delegateAgentIds.length
                  ? panel.delegateAgentIds
                      .map((id) => agents.find((agent) => agent.id === id)?.name ?? id)
                      .join("、")
                  : t("关闭")
              )}
            </p>
          </form>
          <p className="text-xs leading-5 text-muted-foreground">
            {t(
              "只接受已配对账号的私聊。/new 新对话，/stop 停止当前任务；回复问题通知即可作答。不要发送密码或验证码。"
            )}
          </p>
          {!!panel.notices.length && (
            <div className="space-y-3">
              <h3 className="text-sm font-medium">{t("需要核对的通知")}</h3>
              {panel.notices.map((notice) => (
                <div
                  key={notice.id}
                  className="space-y-2 border-l-2 border-betelgeuse pl-3 text-sm"
                >
                  <p>
                    {notice.status === "unknown"
                      ? t("发送结果未知，消息可能已经到达。")
                      : t("Telegram 明确拒绝发送。")}
                  </p>
                  <p className="text-xs break-words text-muted-foreground">
                    {notice.last_error}
                  </p>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() =>
                      void change({
                        action: "retry",
                        id: notice.id,
                        acknowledgeDuplicate: true,
                      })
                    }
                  >
                    {t("我已核对，允许重发（可能重复）")}
                  </Button>
                </div>
              ))}
            </div>
          )}
        </fieldset>
      )}
    </section>
  )
}
