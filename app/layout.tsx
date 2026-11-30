import type { Metadata, Viewport } from "next"
import localFont from "next/font/local"

import "./globals.css"
import { PwaRegister } from "@/components/pwa-register"
import { ThemeProvider } from "@/components/theme-provider"
import { Toaster } from "@/components/ui/toast"
import { TooltipProvider } from "@/components/ui/tooltip"
import { cn } from "@/lib/utils"
import { I18nProvider } from "@/lib/i18n/client"
import { getLocale, getT } from "@/lib/i18n/server"

// Fonts ship with the app (npm, SIL OFL); nothing is fetched from a font CDN
const inter = localFont({
  src: [
    {
      path: "../node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2",
      weight: "100 900",
    },
    {
      path: "../node_modules/@fontsource-variable/inter/files/inter-latin-ext-wght-normal.woff2",
      weight: "100 900",
    },
  ],
  variable: "--font-inter",
  display: "swap",
})
const mono = localFont({
  src: "../node_modules/@fontsource-variable/jetbrains-mono/files/jetbrains-mono-latin-wght-normal.woff2",
  weight: "100 800",
  variable: "--font-jetbrains",
  display: "swap",
})

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT()
  return {
    title: { default: "OwnDesk", template: "%s · OwnDesk" },
    description: t("你的私人助手：聊天、办事和记忆"),
    applicationName: "OwnDesk",
    // iOS "添加到主屏幕": full screen, own icon (the manifest covers Android and desktop)
    appleWebApp: { capable: true, title: "OwnDesk", statusBarStyle: "default" },
    icons: { apple: "/icons/apple-touch-icon.png" },
  }
}

export const viewport: Viewport = {
  // Lets the page use the whole screen of a notched phone when installed
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#1e1915" },
    { media: "(prefers-color-scheme: light)", color: "#f8f5ee" },
  ],
}

// Everything is read from the local database at request time
export const dynamic = "force-dynamic"

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const locale = await getLocale()
  return (
    <html
      lang={locale}
      suppressHydrationWarning
      className={cn(inter.variable, mono.variable)}
    >
      {/* Browser extensions add attributes to <body> before React loads */}
      <body suppressHydrationWarning>
        <I18nProvider locale={locale}>
          <ThemeProvider>
            <TooltipProvider delay={300}>{children}</TooltipProvider>
            <Toaster />
            <PwaRegister />
          </ThemeProvider>
        </I18nProvider>
      </body>
    </html>
  )
}
