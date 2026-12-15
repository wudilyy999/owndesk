import type { Rule } from "@/lib/evolution/correction-rules"
import type { Translate } from "@/lib/i18n/core"

export function describeRule(rule: Rule, t: Translate) {
  if (rule.kind === "text") return t("“{0}” 替换为 “{1}”", rule.before, rule.after)
  if (rule.kind === "cell")
    return t("第 {0} 行 · {1} 改为 {2}", rule.row, rule.target, rule.answer)
  return (
    rule.target +
    " = " +
    rule.left +
    " " +
    (rule.op === "*" ? "×" : rule.op) +
    " " +
    rule.right +
    (rule.extra ? " + " + rule.extra : "")
  )
}
