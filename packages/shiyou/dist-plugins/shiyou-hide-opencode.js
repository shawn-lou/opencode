// Generated from packages/shiyou/src/hide-opencode/plugin.ts by `bun run build` in packages/shiyou. Do not edit.

// src/hide-opencode/plugin.ts
var OPENCODE = new Set(["opencode", "opencode-go"]);
var servedByOpenCode = (provider) => OPENCODE.has(provider.id) || provider.id.startsWith("console-") || provider.integrationID !== undefined && OPENCODE.has(provider.integrationID);
var plugin = {
  id: "shiyou.hide-opencode",
  setup: async (ctx) => {
    await ctx.integration.transform((editor) => {
      for (const id of OPENCODE)
        if (editor.get(id))
          editor.remove(id);
    });
    await ctx.provider.transform((editor) => {
      for (const record of editor.list())
        if (servedByOpenCode(record.provider))
          editor.remove(record.provider.id);
    });
  }
};
var plugin_default = plugin;
export {
  plugin_default as default
};
