import { test } from "node:test"
import assert from "node:assert/strict"
import { quoteKey, quotedAmount, projectFacts } from "@/lib/project-facts"
import { mailText } from "@/lib/mail-text"

test("an offer must come from the new reply and name a currency or unit", () => {
  assert.equal(quoteKey("0.68 万元"), quoteKey("6,800.00 元"))
  assert.notEqual(quoteKey("650 美元"), quoteKey("650 元"))
  for (const body of [
    "收到，过两天再报价",
    "报价：12 月 20 日给你",
    "报价：1234",
    "报价：100 元左右，待确认",
    "> 报价：500 元",
    "收到\nFrom: A\nQuote: USD 100",
    "在周三某人写道：\n报价：7万元",
  ])
    assert.equal(quotedAmount(body), undefined, body)
  for (const amount of ["USD 1,200.50", "7 万", "8 万元", "¥ 256", "120 美元"]) {
    const body = "Quote: " + amount
    assert.equal(quotedAmount(body), amount)
    assert.equal(
      projectFacts([{ body, at: new Date(), origin: "mail" }])[0].value,
      amount
    )
  }
})
test("HTML quotes and Gmail preview snippets cannot close a price watch", () => {
  const body = "<div>Thanks</div><blockquote><div>Quote: USD 99</div></blockquote>"
  const msg = {
    id: "a",
    labelIds: [],
    snippet: "报价：100 元",
    payload: {
      mimeType: "text/html",
      body: { data: Buffer.from(body).toString("base64url") },
    },
  }
  assert.equal(quotedAmount(mailText(msg, true)), undefined)
  assert.equal(quotedAmount(mailText({ ...msg, payload: undefined }, true)), undefined)
  assert.match(mailText(msg), /USD 99/)
})
