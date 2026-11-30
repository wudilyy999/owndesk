"use client"
import { createContext, useContext, type ReactNode } from "react"
import {
  DEFAULT_LOCALE,
  LOCALE_COOKIE,
  pageLocale,
  translatorFor,
  type Locale,
} from "./core"

const LocaleContext = createContext<Locale>(DEFAULT_LOCALE)

export function I18nProvider({
  locale,
  children,
}: {
  locale: Locale
  children: ReactNode
}) {
  return <LocaleContext.Provider value={locale}>{children}</LocaleContext.Provider>
}

export const useLocale = () => useContext(LocaleContext)
export const useT = () => translatorFor(useLocale())

// For messages that arrive outside rendering, such as errors returned by the server
export const translateMessage = (text: string) =>
  typeof text === "string" ? translatorFor(pageLocale())(text) : text

export function setLocale(locale: Locale) {
  document.cookie = `${LOCALE_COOKIE}=${locale}; path=/; max-age=31536000; samesite=lax`
  window.location.reload()
}
