// Capture only after a toolbar click or the bound keyboard command. Keep the
// page bitmap in extension memory and transfer only the owner's final crop.
chrome.action.onClicked.addListener(async (tab) => {
  const key = crypto.randomUUID()
  try {
    const page = new URL(tab.url)
    if (!["http:", "https:"].includes(page.protocol)) throw new Error("Unsupported page")
    const data = await chrome.tabs.captureVisibleTab(tab.windowId, { format: "png" })
    const [active] = await chrome.tabs.query({ active: true, windowId: tab.windowId })
    if (active.id !== tab.id || active.url !== tab.url)
      throw new Error("The active tab changed")
    await chrome.storage.session.set({
      [key]: { data, source: page.origin + page.pathname },
    })
  } catch {
    await chrome.tabs.create({ url: chrome.runtime.getURL("clip.html") })
    return
  }
  await chrome.tabs.create({ url: chrome.runtime.getURL("clip.html#" + key) })
})
