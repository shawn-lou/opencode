// shiyou: fork-only. Two settings pages over the files shiyou's own server reads, each with a command that opens it:
// Model providers (`providers.js`) and MCP servers (`mcp.js`). The server's side is `packages/shiyou`.

const plugin = require("@opencode/plugin");
const providers = require("./providers");
const mcp = require("./mcp");

module.exports = plugin.defineWindow((ctx) => {
    providers.add(ctx);
    mcp.add(ctx);
});
