"use client"
import { useActionState } from "react"
import { useT } from "@/lib/i18n/client"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { previewCorrection, applyCorrection } from "./actions"
import { describeRule } from "./label"

export function CorrectionForm({
  artifact,
  header,
  enabled,
}: {
  artifact: string
  header?: string[]
  enabled: boolean
}) {
  const t = useT()
  const [state, preview, busy] = useActionState(
    previewCorrection.bind(null, artifact),
    {}
  )
  const proposal = state.proposal
  return (
    <div className="card space-y-4">
      <form action={preview} className="grid gap-4 text-sm">
        <input type="hidden" name="kind" value={header ? "cell" : "text"} />
        {header ? (
          <>
            <p>{t("改正一个数值，我会找出能算出它的列。数据行从 1 开始，不含表头。")}</p>
            <div className="grid gap-3 sm:grid-cols-3">
              <label>
                {t("要更正的列")}
                <select required name="target" className="w-full">
                  {header.map((h) => (
                    <option key={h}>{h}</option>
                  ))}
                </select>
              </label>
              <label>
                {t("数据行")}
                <Input type="number" name="row" min="1" required defaultValue={1} />
              </label>
              <label>
                {t("正确数值")}
                <Input name="answer" required inputMode="decimal" maxLength={40} />
              </label>
            </div>
          </>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            <label>
              {t("原来的用语")}
              <Input name="before" required maxLength={256} />
            </label>
            <label>
              {t("改成什么")}
              <Input name="after" required maxLength={256} />
            </label>
          </div>
        )}
        <Button type="submit" variant="outline" disabled={busy}>
          {t("预览更正")}
        </Button>
      </form>
      {state.error && (
        <p role="alert" className="text-sm text-destructive">
          {t(state.error)}
        </p>
      )}
      {proposal && (
        <section className="space-y-3 text-sm" aria-label={t("确认做法")}>
          <p className="font-medium">{t("选择这次要采用的做法")}</p>
          {proposal.options.map(({ index, rule, changes, before, after }) => (
            <form
              action={applyCorrection.bind(null, artifact, proposal.id, proposal.example)}
              key={proposal.id + index}
              className="tile space-y-2 p-4 [overflow-wrap:anywhere]"
            >
              <input type="hidden" name="choice" value={index} />
              <p className="font-semibold">{describeRule(rule, t)}</p>
              <p className="text-muted-foreground">
                {t("修改 {0} 处 · 首处：{1} → {2}", changes, before, after)}
              </p>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="submit"
                  variant="outline"
                  size="sm"
                  name="scope"
                  value="once"
                  disabled={busy}
                >
                  {t("只改这次")}
                </Button>
                {enabled && rule.kind !== "cell" && (
                  <Button
                    type="submit"
                    size="sm"
                    name="scope"
                    value="future"
                    disabled={busy}
                  >
                    {t("以后都这样")}
                  </Button>
                )}
              </div>
            </form>
          ))}
          {header && proposal.options.length === 1 && (
            <p>{t("没有从这行推断出可靠的算法，可单独修正这一格。")}</p>
          )}
          <p className="text-xs leading-5 text-muted-foreground">
            {enabled
              ? t(
                  "长期做法会在复验通过后用于这个助手今后交付的同名文件。列名或用语会作为要求提供给该助手。"
                )
              : t("开启自我改进后可保留长期做法。")}
          </p>
        </section>
      )}
    </div>
  )
}
