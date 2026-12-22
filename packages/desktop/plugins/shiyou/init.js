// shiyou: fork-only. What shiyou adds to OpenCode's own Settings pages, each with a command that opens it: the user's own
// providers on Providers (`providers.js`), MCP servers on Extensions > MCPs (`mcp.js`) and skills on Extensions > Skills
// (`skills.js`). And the prompt to add a provider when there is no model to use (`setup.js`). The server's side is
// `packages/shiyou`.

const plugin = require("@opencode/plugin");
const providers = require("./providers");
const mcp = require("./mcp");
const skills = require("./skills");
const setup = require("./setup");

module.exports = plugin.defineWindow((ctx) => {
    const providersPage = providers.add(ctx);
    mcp.add(ctx);
    skills.add(ctx);
    setup.add(ctx, providersPage);
});
