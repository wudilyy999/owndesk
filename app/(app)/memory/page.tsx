import type { Metadata } from "next"
import { headers } from "next/headers"
import { redirect } from "next/navigation"
import { requireOwner } from "@/lib/auth"
import { HttpError } from "@/lib/errors"
import { getT } from "@/lib/i18n/server"
import { MemoryPage } from "@/components/companion/pages"

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getT())("记忆") }
}

export default async function Page() {
  try {
    await requireOwner(await headers())
  } catch (error) {
    if (error instanceof HttpError && error.status === 401) redirect("/login")
    throw error
  }
  return <MemoryPage />
}
