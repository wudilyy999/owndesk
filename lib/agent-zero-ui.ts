import { readFile } from "node:fs/promises"
import path from "node:path"
import { installedAgentZeroPlugins, loadAgentZeroPackage } from "@/lib/agent-zero-plugins"
import { pluginPath, pluginNameSchema } from "@/lib/agent-zero"
import { HttpError } from "@/lib/errors"

const prefix = "/api/plugins/agent-zero/runtime/"
const contentTypes: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".woff2": "font/woff2",
  ".json": "application/json",
}
export function pluginUiBootstrap(
  plugin: string,
  agentId: string,
  commit: string,
  contextId?: string,
  settings = false
) {
  return `<link rel="stylesheet" href="${prefix}platform.css"><script>
window.A0_CONTEXT_ID=window.__context=${JSON.stringify(contextId ?? null)};
window.OWNDESK_PLUGIN=${JSON.stringify({ plugin, agentId, commit })};
const originalFetch=window.fetch.bind(window);
window.fetch=(input,options={})=>{ const url=new URL(typeof input==='string'?input:input.url,location.href);if(url.origin===location.origin && url.pathname.startsWith('/api/plugins/') && !url.pathname.startsWith('${prefix}')){url.searchParams.set('agentId',window.OWNDESK_PLUGIN.agentId);url.searchParams.set('commit',window.OWNDESK_PLUGIN.commit);const headers=new Headers(options.headers || (input instanceof Request?input.headers:undefined));if(!headers.has('X-Plugin-Request-ID'))headers.set('X-Plugin-Request-ID',crypto.randomUUID());options={...options,headers};return originalFetch(input instanceof Request ? new Request(url,input) : url,options)}return originalFetch(input,options)};
window.showToast=(message)=>{let item=document.getElementById('plugin-notice');if(!item){item=document.createElement('p');item.id='plugin-notice';item.setAttribute('role','status');document.body.append(item)}item.textContent=message};
window.closeModal=()=>window.parent.postMessage({type:'owndesk-plugin-close'},location.origin);
document.addEventListener('DOMContentLoaded',()=>{const script=document.createElement('script');script.src='${prefix}vendor/alpine.min.js';document.head.append(script)});
</script>${settings ? `<script type="module">import {store} from '${prefix}components/plugins/plugin-settings-store.js';</script>` : ""}`
}
export function rewritePluginAsset(source: string) {
  return source.replace(/(["'])\/(js|components)\//g, `$1${prefix}$2/`)
}
export async function pluginAsset(plugin: string, names: string[], url: URL) {
  plugin = plugin.replaceAll("-", "_")
  pluginNameSchema.parse(plugin)
  const file = pluginPath(names.join("/"))
  if (!/^(webui|extensions\/webui)\//.test(file))
    throw new HttpError(404, "Unknown plugin asset")
  const installation = (await installedAgentZeroPlugins()).find(
    (item) => item.id === plugin && item.enabled
  )
  if (!installation) throw new HttpError(404, "Plugin is not enabled")
  if (
    url.searchParams.has("commit") &&
    url.searchParams.get("commit") !== installation.commit
  )
    throw new HttpError(409, "Plugin version changed; reopen its panel")
  const pkg = await loadAgentZeroPackage(plugin, installation.commit)
  if (!Object.hasOwn(pkg.files, file))
    throw new HttpError(404, "Plugin asset was not packaged")
  const type = contentTypes[path.extname(file)] ?? "application/octet-stream"
  let bytes = Buffer.from(pkg.files[file], "base64")
  if (file.endsWith(".html")) {
    const agentId = url.searchParams.get("agentId")
    if (!agentId) throw new HttpError(400, "Choose an assistant for this plugin panel")
    const source = bytes.toString("utf8")
    const settings =
      /plugin-settings-store|\$store[.]pluginSettings|x-model(?:[.]\w+)?=["']config[.]/.test(
        source
      )
    const bootstrap = pluginUiBootstrap(
      plugin,
      agentId,
      installation.commit,
      url.searchParams.get("contextId") ?? undefined,
      settings
    )
    let html = rewritePluginAsset(source)
    if (settings) {
      html = html.replace(
        /<body([^>]*)>/i,
        '<body$1 x-data="{ get config(){return $store.pluginSettings.settings} }">'
      )
      const footer =
        '<div class="plugin-settings-footer" x-data><button type="button" @click="$store.pluginSettings.saveSettings()">Save settings</button><span role="status" x-text="$store.pluginSettings.notice"></span></div>'
      html = html.includes("</body>")
        ? html.replace("</body>", footer + "</body>")
        : html + footer
    }
    html = html.includes("<head>")
      ? html.replace("<head>", "<head>" + bootstrap)
      : bootstrap + html
    bytes = Buffer.from(html)
  } else if (file.endsWith(".js"))
    bytes = Buffer.from(rewritePluginAsset(bytes.toString("utf8")))
  return { bytes, type }
}

export async function pluginRuntimeAsset(names: string[]) {
  const file = pluginPath(names.join("/"))
  const allowed = [
    "vendor/alpine.min.js",
    "js/AlpineStore.js",
    "platform.css",
    "components/notifications/notification-store.js",
    "components/plugins/plugin-settings-store.js",
    "js/api.js",
    "js/modals.js",
  ]
  if (!allowed.includes(file))
    throw new HttpError(404, `Plugin UI adapter ${file} is not available`)
  return {
    bytes: await readFile(path.resolve("scripts/agent-zero-compat/webui", file)),
    type: contentTypes[path.extname(file)] ?? "application/octet-stream",
  }
}
