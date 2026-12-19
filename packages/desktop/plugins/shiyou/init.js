// shiyou: fork-only. What shiyou adds to OpenCode's own Settings pages, each with a command that opens it: the user's own
// providers on Providers (`providers.js`), MCP servers on Extensions > MCPs (`mcp.js`) and skills on Extensions > Skills
// (`skills.js`). The server's side is `packages/shiyou`.

const plugin = require("@opencode/plugin");
const providers = require("./providers");
const mcp = require("./mcp");
const skills = require("./skills");

module.exports = plugin.defineWindow((ctx) => {
    providers.add(ctx);
    mcp.add(ctx);
    skills.add(ctx);
});
