import type { WorkstationAccess } from "@/lib/agent/workstation-access"
export function WorkstationAccessPicker({
  value,
  onChange,
}: {
  value: WorkstationAccess | ""
  onChange: (value: WorkstationAccess | "") => void
}) {
  return (
    <label className="flex items-center gap-2 text-sm">
      权限
      <select
        value={value}
        onChange={(e) => onChange(e.target.value as WorkstationAccess | "")}
      >
        <option value="">跟随设置</option>
        <option value="standard">重要操作先问我</option>
        <option value="unattended">完全权限</option>
      </select>
    </label>
  )
}
