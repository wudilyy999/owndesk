"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { useT } from "@/lib/i18n/client"

export function Login() {
  const t = useT()

  const router = useRouter()
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6 py-12">
      <div className="mb-6 flex flex-col items-center gap-3 text-center">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/icons/icon-192.png" alt="" className="size-12 rounded-xl shadow-xs" />
        <p className="text-sm text-muted-foreground">
          {t("你的私人助手，带着自己的电脑")}
        </p>
      </div>
      <div className="card space-y-6">
        <h1 className="text-2xl font-semibold tracking-tight">{t("登录 OwnDesk")}</h1>
        <form
          className="space-y-4"
          onSubmit={async (event) => {
            event.preventDefault()
            setBusy(true)
            setError("")
            const form = new FormData(event.currentTarget)
            try {
              const response = await fetch("/api/auth/sign-in/email", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  email: form.get("email"),
                  password: form.get("password"),
                }),
              })
              if (!response.ok) {
                const result = await response.json()
                throw new Error(result.message ?? t("登录失败"))
              }
              router.push("/")
              router.refresh()
            } catch (error) {
              setError(error instanceof Error ? error.message : String(error))
            } finally {
              setBusy(false)
            }
          }}
        >
          <label className="block space-y-2 text-sm font-medium">
            {t("邮箱")}
            <Input name="email" type="email" autoComplete="username" required />
          </label>
          <label className="block space-y-2 text-sm font-medium">
            {t("密码")}
            <Input
              name="password"
              type="password"
              autoComplete="current-password"
              required
            />
          </label>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <Button type="submit" className="w-full" disabled={busy}>
            {busy ? t("正在登录…") : t("登录")}
          </Button>
        </form>
      </div>
    </main>
  )
}
