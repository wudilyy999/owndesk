import { createStore } from "/api/plugins/agent-zero/runtime/js/AlpineStore.js"
export const store = createStore("pluginSettings", {
  pluginName: window.OWNDESK_PLUGIN.plugin,
  settings: {},
  notice: "",
  enabled: true,
  async init() {
    await this.loadSettings()
  },
  async loadSettings() {
    const response = await fetch("/api/plugins/agent-zero", { cache: "no-store" })
    const body = await response.json()
    if (!response.ok) throw new Error(body.error)
    const item = body.find((value) => value.id === this.pluginName)
    if (!item || item.commit !== window.OWNDESK_PLUGIN.commit)
      throw new Error("Plugin version changed; reopen its panel")
    this.settings = item.config
    this.enabled = item.enabled
  },
  async saveSettings() {
    this.notice = ""
    try {
      const response = await fetch("/api/plugins/agent-zero", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: this.pluginName,
          enabled: this.enabled,
          config: this.settings,
        }),
      })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error)
      this.settings = body.find((item) => item.id === this.pluginName).config
      this.notice = "Settings saved"
    } catch (error) {
      this.notice = error.message
      throw error
    }
  },
  async setPluginEnabled(enabled) {
    this.enabled = enabled
    await this.saveSettings()
  },
})
