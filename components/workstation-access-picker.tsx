import type { WorkstationAccess } from "@/lib/agent/workstation-access"
import { useT } from "@/lib/i18n/client"
export function WorkstationAccessPicker({
  value,
  onChange,
}: {
  value: WorkstationAccess | ""
  onChange: (value: WorkstationAccess | "") => void
}) {
  const t = useT()

  return (
    <label className="flex items-center gap-2 text-sm">
      {t("权限")}
      <select
        value={value}
        onChange={(e) => onChange(e.target.value as WorkstationAccess | "")}
      >
        <option value="">{t("跟随设置")}</option>
        <option value="standard">{t("重要操作先问我")}</option>
        <option value="unattended">{t("完全权限")}</option>
      </select>
    </label>
  )
}
