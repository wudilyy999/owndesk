// Exercise the same read/write APIs on a real isolated origin-private file system.
const folder = async () => {
  const root = await navigator.storage.getDirectory(),
    inbox = await root.getDirectoryHandle("inbox", { create: true })
  const source = await inbox.getFileHandle("local.csv", { create: true }),
    writer = await source.createWritable()
  await writer.write("city,code\nOslo,3")
  await writer.close()
  await inbox.getFileHandle("excluded.xyz", { create: true })
  await inbox.getDirectoryHandle("private", { create: true })
  return inbox
}
Object.defineProperty(window, "showDirectoryPicker", { value: folder })
Object.defineProperty(window, "showSaveFilePicker", {
  value: async ({ suggestedName }) =>
    (await navigator.storage.getDirectory()).getFileHandle(suggestedName, {
      create: true,
    }),
})
let consumer
Object.defineProperty(window, "launchQueue", {
  value: {
    setConsumer(fn) {
      consumer = fn
    },
  },
})
window.addEventListener("test-open", async () =>
  consumer({ files: [await (await folder()).getFileHandle("local.csv")] })
)
