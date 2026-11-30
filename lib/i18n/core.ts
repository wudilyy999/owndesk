// Interface language. Chinese source text is the message key: Chinese pages show it as
// written, English pages look it up in en.json and fall back to Chinese when missing.
// Server errors written in English get a Chinese wording from zh-errors.json.
import en from "./en.json"
import zhErrors from "./zh-errors.json"

export const LOCALES = ["zh-CN", "en"] as const
export type Locale = (typeof LOCALES)[number]
export const DEFAULT_LOCALE: Locale = "zh-CN"
export const LOCALE_COOKIE = "owndesk-locale"
export const LOCALE_NAMES: Record<Locale, string> = { "zh-CN": "简体中文", en: "English" }

export type Translate = (text: string, ...values: unknown[]) => string

export function parseLocale(value: string | null | undefined): Locale {
  return value === "en" ? "en" : DEFAULT_LOCALE
}

// Fills {0}, {1}... and keeps the spaces around the text, so JSX spacing survives
function createTranslator(messages: Record<string, string>): Translate {
  return (text, ...values) => {
    const key = text.trim()
    const lead = key ? text.slice(0, text.indexOf(key)) : ""
    const trail = text.slice(lead.length + key.length)
    const found = (key && messages[key]) || key
    const filled = values.length
      ? found.replace(/\{(\d+)\}/g, (match, index: string) =>
          Number(index) < values.length ? String(values[Number(index)]) : match
        )
      : found
    return lead + filled + trail
  }
}

// One translator per language, so hooks that list it as a dependency never re-run
const translators: Record<Locale, Translate> = {
  "zh-CN": createTranslator(zhErrors as Record<string, string>),
  en: createTranslator(en as Record<string, string>),
}

export const translatorFor = (locale: Locale) => translators[locale]

// Dates follow the interface language; <html lang> is set from the same cookie on every page
export const pageLocale = (): Locale =>
  typeof document === "undefined"
    ? DEFAULT_LOCALE
    : parseLocale(document.documentElement.lang)
