// OwnDesk service worker: makes the app installable, shows a friendly page when the server
// cannot be reached, and shows web notifications (push). It never stores pages, API answers or
// chat messages: they are private and must always come from the server.
const OFFLINE = "/offline.html"
const CACHE = "owndesk-shell-v1"
const SHELL = [OFFLINE, "/icons/icon-192.png"]

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting())
  )
})

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)))
      )
      .then(() => self.clients.claim())
  )
})

// One-use handoff from the operating system. Keep shared content only in this
// worker's memory. The URL and server never receive the text or files at this step.
const shares = new Map()
async function receiveShare(request) {
  const next = new URL("/device", self.location.origin)
  const data = await request.formData()
  const files = data.getAll("files").filter((file) => file instanceof File && file.name)
  const text = ["title", "text", "url"]
    .map((k) => data.get(k))
    .filter((v) => typeof v === "string" && v.trim())
    .join("\n")
  if (
    files.length > 8 ||
    files.some((f) => f.size > 20 * 1024 * 1024) ||
    text.length > 8000 ||
    (!text && !files.length)
  ) {
    next.hash = "invalid"
    return Response.redirect(next.href, 303)
  }
  const key = crypto.randomUUID()
  shares.set(key, { text, files, until: Date.now() + 120000 })
  setTimeout(() => shares.delete(key), 120000)
  next.hash = "share=" + key
  return Response.redirect(next.href, 303)
}
self.addEventListener("message", (e) => {
  if (e.data?.type !== "device-share" || !e.ports[0] || !e.source?.url) return
  const url = new URL(e.source.url)
  if (url.origin !== self.location.origin || url.pathname !== "/device") return
  const key = e.data.key,
    item = shares.get(key)
  shares.delete(key)
  e.ports[0].postMessage(item && Date.now() < item.until ? item : null)
})

self.addEventListener("fetch", (event) => {
  const request = event.request
  if (
    request.mode === "navigate" &&
    request.method === "POST" &&
    request.url === self.location.origin + "/device/share"
  ) {
    event.respondWith(receiveShare(request))
    return
  }
  // Only page loads fall back to the offline page; everything else goes straight to the network
  if (request.mode !== "navigate") return
  event.respondWith(fetch(request).catch(() => caches.match(OFFLINE)))
})

// Web Push (lib/companion/push.ts). Every push must show a notification right away: Safari
// withdraws the permission from sites that receive a push and show nothing.
self.addEventListener("push", (event) => {
  let data = {}
  try {
    data = event.data ? event.data.json() : {}
  } catch {
    data = {}
  }
  const url =
    typeof data.url === "string" && data.url.startsWith("/") ? data.url : "/companion"
  event.waitUntil(
    self.registration.showNotification(data.title || "新消息", {
      body: data.body || "发来一条消息",
      tag: data.tag,
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
      data: { url },
    })
  )
})

// A tap opens the chat: the window that is already open if there is one
self.addEventListener("notificationclick", (event) => {
  event.notification.close()
  const target = new URL(
    event.notification.data?.url || "/companion",
    self.location.origin
  )
  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then(async (windows) => {
        const open = windows.find(
          (client) => new URL(client.url).origin === target.origin
        )
        if (open) {
          await open.focus()
          if ("navigate" in open && new URL(open.url).pathname !== target.pathname)
            return open.navigate(target.href)
          return undefined
        }
        return self.clients.openWindow(target.href)
      })
  )
})
