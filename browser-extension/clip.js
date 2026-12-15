const zh = navigator.language.startsWith("zh")
const text = (cn, en) => (zh ? cn : en)
const byId = (id) => document.getElementById(id)
const view = byId("view"),
  ctx = view.getContext("2d"),
  send = byId("send"),
  all = byId("all"),
  host = byId("host"),
  info = byId("status")
document.documentElement.lang = zh ? "zh-CN" : "en"
byId("hint").textContent = text(
  "拖框选出要交给助手的区域。",
  "Drag a box to select what to share."
)
all.textContent = text("选中整页可见区域", "Select entire viewport")
send.textContent = text("打开 OwnDesk 标注", "Annotate in OwnDesk")
async function show() {
  const key = location.hash.slice(1)
  const item = (await chrome.storage.session.get(key))[key]
  if (!item) {
    all.disabled = true
    info.textContent = text(
      "未取得截图。请在普通网页上再次点击扩展。",
      "No capture. Click the extension on a regular webpage again."
    )
    return
  }
  await chrome.storage.session.remove(key)
  host.value = (await chrome.storage.local.get("deskOrigin")).deskOrigin ?? ""
  byId("source").textContent = item.source
  const image = new Image()
  image.src = item.data
  await image.decode()
  view.width = image.width
  view.height = image.height
  view.hidden = false
  let start, selection
  function draw(box) {
    ctx.drawImage(image, 0, 0)
    selection = box
    send.disabled = !box
    if (!box) return
    const { x, y, w, h } = box
    ctx.fillStyle = "#05102088"
    ctx.fillRect(0, 0, view.width, view.height)
    ctx.drawImage(image, x, y, w, h, x, y, w, h)
    ctx.strokeStyle = "#2074ff"
    ctx.lineWidth = 3
    ctx.strokeRect(x, y, w, h)
  }
  draw()
  function point(e) {
    const r = view.getBoundingClientRect()
    return {
      x: Math.min(
        view.width,
        Math.max(0, Math.round(((e.clientX - r.left) * view.width) / r.width))
      ),
      y: Math.min(
        view.height,
        Math.max(0, Math.round(((e.clientY - r.top) * view.height) / r.height))
      ),
    }
  }
  function move(e) {
    if (!start) return
    const p = point(e),
      w = Math.abs(start.x - p.x),
      h = Math.abs(start.y - p.y)
    draw(
      w >= 5 && h >= 5
        ? { x: Math.min(start.x, p.x), y: Math.min(start.y, p.y), w, h }
        : null
    )
  }
  view.onpointerdown = (e) => {
    if (!e.isPrimary) return
    view.setPointerCapture(e.pointerId)
    start = point(e)
    draw()
  }
  view.onpointermove = move
  view.onpointerup = (e) => {
    move(e)
    start = null
  }
  view.onpointercancel = () => {
    start = null
    draw()
  }
  all.onclick = () => draw({ x: 0, y: 0, w: view.width, h: view.height })
  let pending
  window.addEventListener("message", (e) => {
    if (
      !pending ||
      e.source !== pending.target ||
      e.origin !== pending.origin ||
      e.data?.ready !== pending.token
    )
      return
    const { target, token, origin, blob } = pending
    pending = null
    void blob.then((image) => {
      if (!image) {
        info.textContent = text("图片编码失败", "Cannot encode this image")
        return
      }
      target.postMessage({ token, source: item.source, image }, origin)
      info.textContent = text(
        "选区已交给标注页，关闭此标签可丢弃原截图。",
        "Selection delivered. Close this tab to discard the original."
      )
    })
  })
  document.querySelector("form").onsubmit = (e) => {
    e.preventDefault()
    if (!selection) return
    const url = new URL(host.value)
    if (
      url.username ||
      url.password ||
      url.pathname !== "/" ||
      url.search ||
      url.hash ||
      !(
        url.protocol === "https:" ||
        (url.protocol === "http:" &&
          ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))
      )
    ) {
      info.textContent = text(
        "请填写 OwnDesk 的 HTTPS 站点地址或本机地址。",
        "Use an HTTPS OwnDesk origin or localhost."
      )
      return
    }
    const { x, y, w, h } = selection,
      clip = document.createElement("canvas")
    clip.width = w
    clip.height = h
    clip.getContext("2d").drawImage(image, -x, -y)
    const token = crypto.randomUUID(),
      target = window.open(url.origin + "/capture#clip=" + token, "_blank")
    if (!target) {
      info.textContent = text(
        "请允许打开标注标签页。",
        "Allow the annotation tab to open."
      )
      return
    }
    pending = {
      origin: url.origin,
      token,
      target,
      blob: new Promise((resolve) => clip.toBlob(resolve, "image/png")),
    }
    void chrome.storage.local.set({ deskOrigin: url.origin })
    info.textContent = text(
      "请在 OwnDesk 登录后重试，或等待标注页打开。",
      "Waiting for OwnDesk. If signed out, sign in and try again."
    )
  }
}
show().catch(() => {
  info.textContent = text(
    "无法打开截图，请重试。",
    "Unable to open the capture. Try again."
  )
})
