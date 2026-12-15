// Exclude copied history when deciding what changed in this reply.
function* currentLines(body: string) {
  for (const line of body.split(/\r?\n/)) {
    if (
      /^\s*(?:On .+ wrote:|在.+写道[：:]|[-]+\s*(?:Original Message|Forwarded message|原始邮件|转发邮件)|(?:发件人|From)[：:])/i.test(
        line
      )
    )
      break
    if (!/^\s*[>|]/.test(line)) yield line.trim()
  }
}

// A deadline, a promise or a bare number is not an amount. Require a labelled
// price line and a currency or unit; ambiguous replies stay open for review.
export function quotedAmount(body: string) {
  for (const line of currentLines(body)) {
    if (line.length > 180) continue
    const field =
      /^(?:[-*]\s*)?(?:最新|当前|新|正式|最终)?(?:报价|含税报价|报价金额|quote|quoted price|quotation|price)\s*(?:[:：]|(?:现已|已经|现)?(?:调整为|更新为|改为|确定为|为|是)|is\s+)\s*(.+)$/iu.exec(
        line
      )
    if (!field) continue
    const amount = field[1].replace(/[。.!！]$/, "").trim()
    const value =
      /^(¥|￥|\$|€|£|人民币|USD|CNY|RMB|EUR|GBP)?\s*(\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,4})?\s*(万(?:元)?|元|美元|人民币|USD|CNY|RMB|EUR|GBP)?$/iu.exec(
        amount
      )
    if (value && (value[1] || value[3])) return amount
  }
}

export function quoteKey(amount: string) {
  // Only compare like currencies. Move decimal points as strings to avoid
  // rounding money or treating a reformatted quote as a price change.
  const compact = amount.replace(/[\s,]/g, "").toUpperCase()
  const unit = compact.replace(/[\d.]/g, "")
  const currency =
    unit === "美元"
      ? "USD"
      : unit.replace(/万元?|元$/, "").replace(/^人民币$|^RMB$|^￥$|^¥$/, "CNY") || "CNY"
  const [whole, fraction = ""] = compact.replace(/[^\d.]/g, "").split(".")
  const scaled =
    BigInt(whole + fraction.padEnd(4, "0")) * (unit.includes("万") ? 10000n : 1n)
  return currency + ":" + scaled
}

// Only promote explicit, unquoted fields. Keep the original statement and its source.
// Newest referenced statement wins; free-form prose stays on the timeline.
export function projectFacts(events: { body: string; origin: string; at: Date }[]) {
  const facts = new Map<
    string,
    { field: string; value: string; origin: string; at: Date }
  >()
  for (const event of events) {
    if (!facts.has("报价")) {
      const value = quotedAmount(event.body)
      if (value)
        facts.set("报价", { field: "报价", value, origin: event.origin, at: event.at })
    }
    for (const line of currentLines(event.body)) {
      const match =
        /^\s*(?:[-*]\s*)?(?:最新|当前|新的?)?(报价|付款期限|交付日期|联系人|项目状态|截止日期)\s*(?:[:：]|(?:现已|已经|现)?(?:调整为|更新为|改为|确定为|为|是))\s*(.{1,160})$/u.exec(
          line
        )
      if (match && !facts.has(match[1]))
        facts.set(match[1], {
          field: match[1],
          value: match[2].trim(),
          origin: event.origin,
          at: event.at,
        })
    }
  }
  return [...facts.values()]
}
