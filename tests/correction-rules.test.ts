import { test } from "node:test"
import assert from "node:assert/strict"
import { applyRule, inferRules, evaluateRule } from "@/lib/evolution/correction-rules"
import { publicPersonalCases } from "@/lib/evolution/personal-suite"

test("learn a formula from a corrected cell, keep the original row structure and replay independent cases", () => {
  const input =
    '\uFEFF客户,单价,数量,运费,总计\r\n"A, B",9.99,3,4.25,29.97\r\nZulu,2.10,3,2.60,8.90\r\n'
  const rules = inferRules("private.csv", input, {
    kind: "cell",
    target: "总计",
    row: 1,
    answer: "34.22",
  })
  const selected = rules.find(
    (r) => r.kind === "formula" && r.op === "*" && r.extra === "运费"
  )!
  const result = applyRule(input, selected)
  assert.equal(result.text, input.replace("29.97", "34.22"))
  assert.equal(result.changes, 1)
  assert.equal(applyRule(result.text, selected).changes, 0)
  assert.throws(() => applyRule("数量,运费,总计\n1,2,0", selected), /列名/)
  assert.throws(() => applyRule(input.replace("9.99", ""), selected), /空值/)
  const score = evaluateRule(selected, 1)
  assert.deepEqual([score.before, score.after], [0, 2])
  assert.doesNotMatch(JSON.stringify(score), /单价|Zulu|29\.97|34\.22|总计/)
  assert.notEqual(score.cases[0].prompt, score.cases[1].prompt)
  const visible = publicPersonalCases({
    id: "test",
    revision: 1,
    createdAt: "now",
    cases: score.cases,
  })
  assert.equal(visible.length, 1)
  assert.equal(visible[0].id, score.cases[0].id)
})

test("ambiguous examples stay distinct; a one-off edit affects only the specified cell", () => {
  const table = "a,b,c,out\n2,3,4,0\n10,4,2,0"
  const options = inferRules("data.csv", table, {
    kind: "cell",
    row: 1,
    target: "out",
    answer: "6",
  })
  assert(options.length >= 3)
  assert.equal(applyRule(table, options[0]).text, "a,b,c,out\n2,3,4,6\n10,4,2,0")
  assert.equal(evaluateRule(options[0], 1).cases.length, 0)
  assert.throws(() =>
    inferRules("data.csv", table, {
      kind: "cell",
      row: 1,
      target: "out",
      answer: "=NOW()",
    })
  )
})

test("a wide or ambiguous sheet still accepts an explicit single-cell correction", () => {
  const edit = { kind: "cell", target: "total", row: 1, answer: "2" } as const
  for (const width of [12, 33]) {
    const csv =
      Array.from({ length: width }, (_, i) => "field" + i).join(",") +
      ",total\n" +
      "1,".repeat(width) +
      "0"
    assert.deepEqual(inferRules("wide.csv", csv, edit), [edit])
    assert.equal(applyRule(csv, edit).text, csv.slice(0, -1) + "2")
  }
})

test("literal corrections preserve punctuation and do not claim unrelated text passed", () => {
  const [r] = inferRules("brief.md", "Old, Old", {
    kind: "text",
    before: "Old",
    after: "$& New",
  })
  assert.equal(applyRule("Old, Old", r).text, "$& New, $& New")
  assert.equal(applyRule("already $& New", r).changes, 0)
  assert.throws(() => applyRule("unrelated", r), /没有匹配/)
  assert.equal(evaluateRule(r, 2).after, 2)
  assert.throws(() =>
    inferRules("brief.md", "Old", { kind: "text", before: "Old", after: "Old New" })
  )
})
