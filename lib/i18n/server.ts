import { cookies } from "next/headers"
import { parseLocale, translatorFor, LOCALE_COOKIE, type Locale } from "./core"

export async function getLocale(): Promise<Locale> {
  return parseLocale((await cookies()).get(LOCALE_COOKIE)?.value)
}

export async function getT() {
  return translatorFor(await getLocale())
}
