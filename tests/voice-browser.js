class Recognition extends EventTarget {
  start() {
    window.dispatchEvent(new Event("started"))
  }
  abort() {
    window.dispatchEvent(new Event("aborted"))
    this.onend?.()
  }
  constructor() {
    super()
    window.addEventListener("words", (e) => {
      const { text, final } = e.detail
      this.onresult?.({
        resultIndex: 0,
        results: [{ isFinal: final, 0: { transcript: text } }],
      })
      if (final) {
        this.onend?.()
        this.onend?.()
      }
    })
  }
}
let utterance, prior
Object.defineProperty(window, "SpeechRecognition", { value: Recognition })
Object.defineProperty(window, "SpeechSynthesisUtterance", {
  value: class {
    constructor(value) {
      this.text = value
    }
  },
})
Object.defineProperty(window, "speechSynthesis", {
  value: {
    speak(next) {
      utterance = next
      document.documentElement.dataset.spoken = next.text
    },
    cancel() {
      prior = utterance
      utterance = undefined
    },
  },
})
window.addEventListener("stale", () => prior?.onend?.call(prior, {}))
window.addEventListener("finish", () => utterance?.onend?.call(utterance, {}))
for (const e of ["started", "aborted"])
  window.addEventListener(e, () => {
    const root = document.documentElement
    root.dataset[e] = String(Number(root.dataset[e] ?? 0) + 1)
  })
