"use client"
// "聊天软件" tab: bind Telegram / QQ / WeChat so the same companion answers there.
// Secrets are write-only here: the page only learns whether one is set.
import { useCallback, useEffect, useState } from "react"
import QRCode from "qrcode"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { translateMessage, useT } from "@/lib/i18n/client"

type Base = {
  linked: boolean
  label: string
  proactive: "free" | "limited" | "never"
  heldCount: number
}
type Status = {
  channels: {
    sms: Base & {
      webhookUrl: string
      ending?: string
      peerEnding?: string
      last?: string | null
    }
    telegram: Base & { paired: boolean; usesThisCompanion: boolean }
    qq: Base & { configured: boolean; webhookUrl: string }
    wechat: Base & { connected: boolean; status: string | null }
    wechat_oa: Base & { configured: boolean; encrypted: boolean; webhookUrl: string }
  }
  relay: { configured: boolean }
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    cache: "no-store",
    ...init,
    headers: { "Content-Type": "application/json", ...init?.headers },
  })
  const result = await response.json()
  if (!response.ok) throw new Error(translateMessage(result.error))
  return result
}
const post = (body: unknown) =>
  call<Record<string, unknown>>("/api/companion/channels", {
    method: "POST",
    body: JSON.stringify(body),
  })

const reach = {
  free: "助手可以主动找你",
  limited: "助手只能在你说话后回复；每个时段另有一条召回消息",
  never: "助手只能在你说话后回复；你不在时想说的话会等你下次来时一起说",
} as const

function Card({
  title,
  base,
  children,
}: {
  title: string
  base: Base
  children: React.ReactNode
}) {
  const t = useT()

  return (
    <fieldset className="space-y-2 rounded-xl border border-border p-3">
      <legend className="px-1 text-sm">
        {title}
        <span className="ml-2 text-xs text-faint">
          {base.linked ? t("已绑定") : t("未绑定")}
        </span>
      </legend>
      <p className="text-xs text-faint">
        {t(reach[base.proactive])}
        {base.heldCount > 0 && t("（现在有 {0} 条在等你）", base.heldCount)}
      </p>
      {children}
    </fieldset>
  )
}

export function Channels() {
  const t = useT()

  const [status, setStatus] = useState<Status | null>(null)
  const [error, setError] = useState("")
  const [message, setMessage] = useState("")
  const [code, setCode] = useState<{ channel: string; code: string } | null>(null)
  const [qr, setQr] = useState<{ qrcode: string; image: string } | null>(null)
  const [secrets, setSecrets] = useState<Record<string, string>>({})
  const load = useCallback(async () => {
    try {
      setStatus(await call<Status>("/api/companion/channels"))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    }
  }, [])
  useEffect(() => {
    void load()
  }, [load])

  async function act(body: unknown, done?: string) {
    setError("")
    setMessage("")
    try {
      const result = await post(body)
      if (done) setMessage(done)
      await load()
      return result
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    }
  }
  const field = (name: string, label: string, secret = false) => (
    <label className="block space-y-1 text-sm">
      {label}
      <Input
        type={secret ? "password" : "text"}
        autoComplete="off"
        placeholder={secret ? t("已保存的内容不会显示；留空表示不改") : ""}
        value={secrets[name] ?? ""}
        onChange={(event) =>
          setSecrets((old) => ({ ...old, [name]: event.target.value }))
        }
      />
    </label>
  )
  const save = (channel: "qq" | "wechat_oa" | "relay", names: string[]) =>
    act(
      {
        action: "configure",
        channel,
        values: Object.fromEntries(
          names
            .filter((name) => secrets[`${channel}.${name}`])
            .map((name) => [name, secrets[`${channel}.${name}`]])
        ),
      },
      t("已保存")
    )
  const f = (channel: string, name: string, label: string, secret = false) =>
    field(`${channel}.${name}`, label, secret)

  // Poll the WeChat login while a QR code is on screen
  useEffect(() => {
    if (!qr) return
    let stop = false
    void (async () => {
      while (!stop) {
        const result = (await post({
          action: "wechat-login-poll",
          qrcode: qr.qrcode,
        }).catch(() => null)) as { status?: string } | null
        if (result?.status === "confirmed") {
          setQr(null)
          setMessage(t("微信已连接"))
          await load()
          return
        }
        if (result?.status === "expired") {
          setQr(null)
          setError(t("二维码过期了，请重新获取"))
          return
        }
        await new Promise((resolve) => setTimeout(resolve, 1500))
      }
    })()
    return () => {
      stop = true
    }
  }, [qr, load, t])

  if (!status) return <p className="text-sm text-faint">{error || "…"}</p>
  const { telegram, qq, wechat, wechat_oa, sms } = status.channels
  const bindCode = (channel: "qq" | "wechat_oa") =>
    code?.channel === channel && (
      <p className="rounded-lg bg-muted p-2 text-sm">
        {t("在对应的聊天里发送：")}
        <b>{t("绑定 {0}", code.code)}</b>
        {t("（10 分钟内有效，只能用一次）")}
      </p>
    )
  return (
    <section className="min-h-0 flex-1 space-y-4 overflow-y-auto pb-6">
      <p className="text-xs text-faint">
        {t("在这些软件里聊天的是同一个助手，记忆和聊天记录都相通。")}
      </p>
      <Card title={t("独立短信号码 · Twilio")} base={sms}>
        <p className="text-xs break-all text-muted-foreground">
          {t(
            "把专用号码的短信回调设为 POST 到 {0}。只回复指定手机，费用由 Twilio 计收。",
            sms.webhookUrl
          )}
        </p>
        {sms.linked ? (
          <>
            <p>{t("专用号码尾号 {0} · 主人手机尾号 {1}", sms.ending, sms.peerEnding)}</p>
            {sms.last && (
              <p>
                {t(
                  "最近一条短信：{0}",
                  t(
                    (
                      {
                        sent: "服务商已受理",
                        delivered: "已送达",
                        failed: "发送失败",
                        undelivered: "未送达",
                        unknown: "结果待核对",
                        pending: "等待发送",
                      } as Record<string, string>
                    )[sms.last] ?? sms.last
                  )
                )}
              </p>
            )}
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void act({ action: "sms-disconnect" }, t("已断开短信号码"))}
            >
              {t("断开短信号码")}
            </Button>
          </>
        ) : (
          <>
            {f("sms", "account", "Account SID")}
            {f("sms", "token", "Auth Token", true)}
            {f("sms", "line", t("专用短信号码（含国际区号，如 +1…）"))}
            {f("sms", "peer", t("主人手机（含国际区号）"))}
            <Button
              type="button"
              size="sm"
              onClick={async () => {
                const saved = await act(
                  {
                    action: "sms-link",
                    values: Object.fromEntries(
                      ["account", "token", "line", "peer"].map((k) => [
                        k,
                        secrets["sms." + k],
                      ])
                    ),
                  },
                  t("已绑定")
                )
                if (saved)
                  setSecrets((prev) =>
                    Object.fromEntries(
                      Object.entries(prev).filter(([k]) => !k.startsWith("sms."))
                    )
                  )
              }}
            >
              {t("核对并绑定号码")}
            </Button>
          </>
        )}
      </Card>
      <Card title="Telegram" base={telegram}>
        {!telegram.paired ? (
          <p className="text-xs">{t("先在上面配置并配对 Telegram 机器人。")}</p>
        ) : telegram.linked ? (
          <Button
            size="sm"
            variant="ghost"
            onClick={() =>
              void act({ action: "unbind", channel: "telegram" }, t("已解除"))
            }
          >
            {t("解除（普通消息恢复为交办任务）")}
          </Button>
        ) : (
          <>
            <p className="text-xs text-faint">
              {t(
                "绑定后，你在这个聊天里发的普通文字是和助手聊天；要它办事，它会发确认卡到网页。命令（/stop 等）不变。"
              )}
            </p>
            <Button
              size="sm"
              onClick={() => void act({ action: "telegram-link" }, t("已绑定"))}
            >
              {t("用这个 Telegram 和助手聊天")}
            </Button>
          </>
        )}
      </Card>

      <Card title={t("QQ（官方机器人）")} base={qq}>
        <p className="text-xs text-faint">
          {t("回调地址：{0}（须为公网 https，端口 80/443/8080/8443）", qq.webhookUrl)}
        </p>
        {f("qq", "appId", "AppID")}
        {f("qq", "appSecret", "AppSecret", true)}
        {f(
          "qq",
          "allowedUrlHosts",
          t("已在“消息URL配置”登记的域名（逗号分隔，没有就留空）")
        )}
        <div className="flex gap-2">
          <Button
            size="sm"
            onClick={() => void save("qq", ["appId", "appSecret", "allowedUrlHosts"])}
          >
            {t("保存")}
          </Button>
          {qq.configured && !qq.linked && (
            <Button
              size="sm"
              variant="secondary"
              onClick={async () => {
                const result = (await act({ action: "pair-code", channel: "qq" })) as
                  { code?: string } | undefined
                if (result?.code) setCode({ channel: "qq", code: result.code })
              }}
            >
              {t("生成绑定码")}
            </Button>
          )}
          {qq.linked && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => void act({ action: "unbind", channel: "qq" }, t("已解除"))}
            >
              {t("解除绑定")}
            </Button>
          )}
        </div>
        {bindCode("qq")}
      </Card>

      <Card title={t("微信（ClawBot）")} base={wechat}>
        {wechat.connected ? (
          <>
            <p className="text-xs">
              {t(
                "状态：{0}",
                wechat.status === "ok"
                  ? t("已连接")
                  : wechat.status === "expired"
                    ? t("登录已失效，请重新扫码")
                    : (wechat.status ?? t("未知"))
              )}
            </p>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => void act({ action: "wechat-disconnect" }, t("已断开"))}
            >
              {t("断开")}
            </Button>
          </>
        ) : (
          <>
            <p className="text-xs text-faint">
              {t("需要微信里的 ClawBot 插件；扫码的那个微信号就是唯一能和助手聊天的人。")}
            </p>
            <Button
              size="sm"
              onClick={async () => {
                setError("")
                try {
                  const result = (await post({ action: "wechat-login-start" })) as {
                    qrcode: string
                    content: string
                  }
                  setQr({
                    qrcode: result.qrcode,
                    image: await QRCode.toDataURL(result.content, {
                      margin: 1,
                      width: 220,
                    }),
                  })
                } catch (cause) {
                  setError(cause instanceof Error ? cause.message : String(cause))
                }
              }}
            >
              {t("获取二维码")}
            </Button>
            {}
            {qr && (
              <img
                src={qr.image}
                alt={t("微信扫码登录")}
                width={220}
                height={220}
                className="rounded-lg bg-white p-1"
              />
            )}
          </>
        )}
      </Card>

      <Card title={t("微信公众号（备用）")} base={wechat_oa}>
        <p className="text-xs text-faint">
          {t(
            "服务器地址：{0}。{1}",
            wechat_oa.webhookUrl,
            wechat_oa.encrypted ? t("已设置加密密钥（安全模式）。") : ""
          )}
        </p>
        {f("wechat_oa", "appId", "AppID")}
        {f("wechat_oa", "appSecret", "AppSecret", true)}
        {f("wechat_oa", "token", "Token", true)}
        {f("wechat_oa", "aesKey", t("EncodingAESKey（明文模式留空）"), true)}
        <div className="flex gap-2">
          <Button
            size="sm"
            onClick={() =>
              void save("wechat_oa", ["appId", "appSecret", "token", "aesKey"])
            }
          >
            {t("保存")}
          </Button>
          {wechat_oa.configured && !wechat_oa.linked && (
            <Button
              size="sm"
              variant="secondary"
              onClick={async () => {
                const result = (await act({
                  action: "pair-code",
                  channel: "wechat_oa",
                })) as { code?: string } | undefined
                if (result?.code) setCode({ channel: "wechat_oa", code: result.code })
              }}
            >
              {t("生成绑定码")}
            </Button>
          )}
          {wechat_oa.linked && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() =>
                void act({ action: "unbind", channel: "wechat_oa" }, t("已解除"))
              }
            >
              {t("解除绑定")}
            </Button>
          )}
        </div>
        {bindCode("wechat_oa")}
      </Card>

      <fieldset className="space-y-2 rounded-xl border border-border p-3">
        <legend className="px-1 text-sm">
          {t("固定出口 IP 中转{0}", status.relay.configured ? t("（已配置）") : "")}
        </legend>
        <p className="text-xs text-faint">
          {t(
            "QQ 官方接口和公众号要求调用方 IP 在白名单里；这台机器没有固定公网 IP 时，填你自己服务器上的中转（见 docs/channels.md）。"
          )}
        </p>
        {f("relay", "url", t("中转地址（https://…）"))}
        {f("relay", "key", t("中转密钥"), true)}
        <Button size="sm" onClick={() => void save("relay", ["url", "key"])}>
          {t("保存")}
        </Button>
      </fieldset>
      {error && <p className="text-sm text-destructive">{error}</p>}
      {message && <p className="text-sm text-ok">{message}</p>}
    </section>
  )
}
