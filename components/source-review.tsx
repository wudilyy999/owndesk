"use client"
import { useState } from "react"
import { Button } from "@/components/ui/button"
import { useT } from "@/lib/i18n/client"
type Row = { text: string; old: number | null; next: number | null }
export function SourceReview({ id, roundNo }: { id: string; roundNo: number }) {
  const t = useT()

  const [files, setFiles] = useState<string[]>([]),
    [file, setFile] = useState(""),
    [lines, setLines] = useState<Row[]>([]),
    [total, setTotal] = useState(0),
    [head, setHead] = useState(""),
    [selected, select] = useState<Row | null>(null),
    [note, setNote] = useState(""),
    [info, setInfo] = useState(""),
    [busy, setBusy] = useState(false),
    [key, setKey] = useState("")
  async function run(action: string, path = file, offset = 0) {
    setBusy(true)
    setInfo("")
    try {
      const r = await fetch(`/api/improvements/${encodeURIComponent(id)}/review`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          path,
          roundNo,
          offset,
          head,
          line: selected?.next ?? selected?.old,
          side: selected?.next == null ? "old" : "new",
          note,
          requestId: key,
        }),
      })
      const v = await r.json()
      if (!r.ok) throw Error(v.error)
      if (action === "files") {
        setFiles(v.files.map((f: { path: string }) => f.path))
        if (!v.files.length) setInfo(t("本轮没有文件变更。"))
      } else if (action === "diff") {
        setFile(path)
        setHead(v.head)
        setLines(offset ? [...lines, ...v.lines] : v.lines)
        setTotal(v.total)
        if (!offset) select(null)
      } else {
        setInfo(t("已从此轮创建修改提案：") + v.objectiveId)
        select(null)
        setNote("")
      }
    } catch (e) {
      setInfo(String(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <section aria-label={t("源码审查")} className="space-y-2">
      <Button
        size="sm"
        variant="outline"
        disabled={busy}
        onClick={() => void run("files")}
      >
        {t("逐文件审查")}
      </Button>
      {files.map((f) => (
        <button
          className="block underline"
          disabled={busy}
          key={f}
          onClick={() => void run("diff", f)}
        >
          {f}
        </button>
      ))}
      {file && (
        <div className="max-h-72 overflow-auto">
          <p>{file}</p>
          {lines.map((r, i) => (
            <button
              key={i}
              disabled={busy || (r.old === null && r.next === null)}
              className="block text-left font-mono text-xs whitespace-pre"
              onClick={() => {
                select(r)
                setKey(crypto.randomUUID())
                setNote("")
              }}
            >
              {r.old ?? " "} | {r.next ?? " "} {r.text}
            </button>
          ))}
          {lines.length < total && (
            <button disabled={busy} onClick={() => void run("diff", file, lines.length)}>
              {t("更多行")}
            </button>
          )}
        </div>
      )}
      {selected && (
        <label className="block">
          {t("{0} 第 ", file)}
          {selected.next ?? selected.old}
          {t(" 行")}
          <textarea
            aria-label={t("行内反馈")}
            value={note}
            onChange={(e) => {
              setNote(e.target.value)
              setKey(crypto.randomUUID())
            }}
          />
          <Button disabled={busy || !note.trim()} onClick={() => void run("comment")}>
            {t("按这条反馈从此版继续改")}
          </Button>
        </label>
      )}
      {info && <p role="status">{info}</p>}
    </section>
  )
}
