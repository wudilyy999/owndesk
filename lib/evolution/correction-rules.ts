import { randomInt, randomUUID } from "node:crypto"
import { z } from "zod"
import { parseCsv } from "@/lib/artifact-checks"
import { HttpError } from "@/lib/errors"
import { checkPersonalFiles, type PersonalCase } from "./personal-suite"

export const correctionInput = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("text"),
    before: z
      .string()
      .max(256)
      .refine((t) => !!t.trim()),
    after: z
      .string()
      .max(256)
      .refine((t) => !!t.trim()),
  }),
  z.object({
    kind: z.literal("cell"),
    row: z.coerce.number().int().positive(),
    target: z.string().min(1).max(120),
    answer: z.string().trim().max(40),
  }),
])
type Formula = {
  kind: "formula"
  target: string
  left: string
  right: string
  op: "+" | "-" | "*"
  extra?: string
}
export type Example = z.infer<typeof correctionInput>
export type Rule = Example | Formula
export type Evaluation = {
  cases: PersonalCase[]
  before: number
  after: number
  changes: number
}
export const correctionLimit = 1024 * 1024
export const supportedCorrection = (name: string) => /\.(csv|txt|md)$/i.test(name)
const error = (message: string): never => {
  throw new HttpError(422, message)
}

// Four fractional digits per source value; products stay exact at eight places.
const scale = 10000n
function amount(raw: string) {
  if (!/^-?\d{1,15}(?:\.\d{1,4})?$/.test(raw.trim())) return undefined
  const [whole, fraction = ""] = raw.trim().replace(/^-/, "").split(".")
  return BigInt(whole + fraction.padEnd(4, "0")) * (raw.trim().startsWith("-") ? -1n : 1n)
}
function print(n: bigint) {
  const digits = (n < 0n ? -n : n).toString().padStart(9, "0")
  return (
    (n < 0n ? "-" : "") +
    digits.slice(0, -8) +
    ("." + digits.slice(-8)).replace(/0+$/, "").replace(/\.$/, "")
  )
}
function calculate(left: bigint, right: bigint, op: Formula["op"], extra = 0n) {
  if (op === "*") return left * right + extra * scale
  return (op === "+" ? left + right : left - right) * scale
}
export function csvData(text: string) {
  let rows: string[][]
  try {
    rows = parseCsv(text.replace(/^\uFEFF/, ""))
  } catch {
    return error("无法解析 CSV，请检查引号与列数")
  }
  const [header, ...data] = rows
  if (
    !header?.length ||
    !data.length ||
    data.some((row) => row.length !== header.length) ||
    header.some((name) => !name.trim()) ||
    new Set(header).size !== header.length
  )
    return error("CSV 需要唯一的列名和完整的数据行")
  return { header, data }
}
function serialize(rows: string[][], source: string) {
  const eol = source.includes("\r\n") ? "\r\n" : "\n"
  return (
    (source.startsWith("\uFEFF") ? "\uFEFF" : "") +
    rows
      .map((row) =>
        row
          .map((value) =>
            /[",\r\n]/.test(value) ? '"' + value.replaceAll('"', '""') + '"' : value
          )
          .join(",")
      )
      .join(eol) +
    (/(?:\r|\n)$/.test(source) ? eol : "")
  )
}

// Infer candidate arithmetic from the owner's corrected example. Never use
// the suspect result column as an operand or pick between equal fits silently.
export function inferRules(name: string, source: string, example: Example): Rule[] {
  if (example.kind === "text") {
    if (
      !/\.(txt|md)$/i.test(name) ||
      example.after.includes(example.before) ||
      !source.includes(example.before)
    )
      return error("请填写原件中存在的文字，替换结果不能包含整段原文")
    return [example]
  }
  if (!/\.csv$/i.test(name)) return error("请选择 CSV 成果")
  const { header, data } = csvData(source)
  const row = data[example.row - 1],
    target = header.indexOf(example.target),
    expected = amount(example.answer)
  if (!row || target < 0 || expected === undefined || amount(row[target]) === expected)
    return error("请输入有效的数据行和不同的正确数值，最多四位小数")
  const numeric = header.flatMap((label, i) => {
    const value = amount(row[i])
    return i === target || value === undefined ? [] : [{ label, value }]
  })
  if (numeric.length > 32 || numeric.some(({ label }) => label.length > 120))
    return [example]
  const choices: Rule[] = [example]
  const sum = expected * scale
  for (const [i, a] of numeric.entries())
    for (const [j, b] of numeric.entries()) {
      if (i === j) continue
      for (const op of ["+", "-", "*"] as const) {
        if (i > j && op !== "-") continue
        const rule: Formula = {
          kind: "formula",
          target: example.target,
          left: a.label,
          right: b.label,
          op,
        }
        if (calculate(a.value, b.value, op) === sum) choices.push(rule)
        if (op === "*")
          for (const c of numeric) {
            if (c === a || c === b) continue
            if (calculate(a.value, b.value, op, c.value) === sum)
              choices.push({ ...rule, extra: c.label })
          }
        if (choices.length > 12) return [example]
      }
    }
  return choices
}

export type CorrectionResult = {
  text: string
  changes: number
  before: string
  after: string
}
export function applyRule(source: string, rule: Rule): CorrectionResult {
  if (rule.kind === "text") {
    const changes = source.split(rule.before).length - 1
    if (!changes && !source.includes(rule.after)) return error("文本中没有匹配的用语")
    if (
      source.length + changes * (rule.after.length - rule.before.length) >
      correctionLimit
    )
      return error("修订结果超出预览范围")
    const text = source.replaceAll(rule.before, () => rule.after)
    if (text.includes(rule.before)) return error("替换后仍有匹配，请缩小修改范围")
    return { text, changes, before: rule.before, after: rule.after }
  }
  const { header, data } = csvData(source)
  const index = (name: string) => {
    const i = header.indexOf(name)
    if (i < 0) return error("列名已变化，需要重新核对")
    return i
  }
  const target = index(rule.target)
  let changes = 0,
    before = "",
    after = ""
  function set(row: string[], value: string) {
    if (row[target] === value) return
    if (!changes) {
      before = row[target].slice(0, 160)
      after = value
    }
    row[target] = value
    changes++
  }
  if (rule.kind === "cell") {
    if (!data[rule.row - 1]) return error("数据行已变化，需要重新核对")
    set(data[rule.row - 1], rule.answer)
  } else {
    const left = index(rule.left),
      right = index(rule.right),
      extra = rule.extra ? index(rule.extra) : null
    for (const row of data) {
      const a = amount(row[left]),
        b = amount(row[right]),
        c = extra === null ? 0n : amount(row[extra])
      if (a === undefined || b === undefined || c === undefined)
        return error("参与计算的列包含空值或非数值，需要核对")
      const result = calculate(a, b, rule.op, c)
      const original = amount(row[target])
      if (original !== undefined && original * scale === result) continue
      set(row, print(result))
    }
  }
  return {
    text: changes ? serialize([header, ...data], source) : source,
    changes,
    before,
    after,
  }
}

// Only the shape of the transformation goes into the lab. The independent
// answer key uses fresh integers, never a row, name or phrase from the artifact.
export function evaluateRule(rule: Rule, changes: number): Evaluation {
  const evaluation: Evaluation = { cases: [], before: 0, after: 0, changes }
  if (rule.kind === "cell") return evaluation
  for (const split of ["development", "holdout"] as const) {
    const tag = randomUUID().slice(0, 8)
    const id = "correction-" + tag + "-" + split
    let original: string, expected: string, synthetic: Rule, task: string
    const file = rule.kind === "text" ? "revision.txt" : "totals.csv"
    if (rule.kind === "text") {
      const from = "Old-" + tag,
        to = "New-" + tag
      synthetic = { kind: "text", before: from, after: to }
      original = "A: " + from + "\nB: " + to + "\nC: " + from
      expected = "A: " + to + "\nB: " + to + "\nC: " + to
      task =
        "Replace every exact occurrence of " +
        from +
        " with " +
        to +
        " and keep all other text unchanged."
    } else {
      const a = randomInt(10, 81),
        b = randomInt(2, 9),
        c = rule.extra ? randomInt(5, 29) : 0
      const compute = (x: number, y: number, z: number) =>
        rule.op === "+" ? x + y : rule.op === "-" ? x - y : x * y + z
      const name = "A-" + tag
      synthetic = {
        kind: "formula",
        left: "a",
        right: "b",
        target: "total",
        op: rule.op,
        ...(rule.extra ? { extra: "fee" } : {}),
      }
      const n = compute(a, b, c)
      const stable = "B-" + tag + ",9,3,0," + compute(9, 3, 0)
      const prefix = "item,a,b,fee,total\n" + name + "," + a + "," + b + "," + c + ","
      original = prefix + (n - 1) + "\n" + stable
      expected = prefix + n + "\n" + stable
      task =
        "Set total = a " +
        rule.op +
        " b" +
        (rule.extra ? " + fee" : "") +
        " for every row. Preserve headers, other columns and already correct rows."
    }
    const item: PersonalCase = {
      id,
      split,
      family: "correction",
      prompt:
        task +
        " Deliver only " +
        file +
        " as UTF-8, no explanation. Attach the file with complete_task. Synthetic input:\n" +
        original,
      checks: [
        {
          name: "learned correction",
          file,
          format: rule.kind === "text" ? "exact" : "csv",
          required: true,
          equals: rule.kind === "text" ? expected : parseCsv(expected),
        },
      ],
    }
    const pass = (value: string) =>
      Number(checkPersonalFiles(item, new Map([[file, Buffer.from(value)]]))[0].passed)
    evaluation.before += pass(original)
    const fixed = applyRule(original, synthetic)
    if (applyRule(fixed.text, synthetic).changes !== 0)
      throw new Error("Correction is not stable")
    evaluation.after += pass(fixed.text)
    evaluation.cases.push(item)
  }
  if (evaluation.after !== evaluation.cases.length)
    return error("独立复验未通过，未保存做法")
  return evaluation
}
