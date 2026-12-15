"use client"
import Link from "next/link"
import { useT } from "@/lib/i18n/client"
export function CorrectArtifact({
  file,
}: {
  file: { id: string; name: string; size?: number }
}) {
  const t = useT()
  if (
    !/\.(csv|txt|md)$/i.test(file.name) ||
    (file.size !== undefined && file.size > 1024 * 1024)
  )
    return null
  return (
    <Link
      className="ml-2 text-sm text-primary hover:underline"
      href={"/corrections?artifact=" + encodeURIComponent(file.id)}
      aria-label={t("更正 {0}", file.name)}
    >
      {t("更正")}
    </Link>
  )
}
