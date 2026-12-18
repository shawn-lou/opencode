// shiyou: a plugin for shiyou's bundled server that turns off OpenCode's own services. It removes the OpenCode
// Console sign-in and every provider OpenCode serves: OpenCode Zen with its free models, OpenCode Go, and the
// providers a Console workspace adds. Without the sign-in, OpenCode's hosted web search and voice calls stay off too.
// The code behind them stays in place, so upstream syncs stay easy.

import type { Plugin } from "@opencode/plugin"

const OPENCODE = new Set(["opencode", "opencode-go"])

const servedByOpenCode = (provider: { readonly id: string; readonly integrationID?: string }) =>
  OPENCODE.has(provider.id) ||
  provider.id.startsWith("console-") ||
  (provider.integrationID !== undefined && OPENCODE.has(provider.integrationID))

const plugin: Plugin.Plugin = {
  id: "shiyou.hide-opencode",
  setup: async (ctx) => {
    await ctx.integration.transform((editor) => {
      for (const id of OPENCODE) if (editor.get(id)) editor.remove(id)
    })
    await ctx.provider.transform((editor) => {
      for (const record of editor.list()) if (servedByOpenCode(record.provider)) editor.remove(record.provider.id)
    })
  },
}

export default plugin
