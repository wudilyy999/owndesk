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
      本次工作站权限
      <select
        value={value}
        onChange={(e) => onChange(e.target.value as WorkstationAccess | "")}
      >
        <option value="">使用全局设置</option>
        <option value="standard">标准</option>
        <option value="unattended">Full Access（操作免确认）</option>
      </select>
    </label>
  )
}
