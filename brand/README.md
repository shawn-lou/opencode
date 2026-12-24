# shiyou (识油)

This fork of [OpenCode](https://github.com/anomalyco/opencode) ships its desktop client as **shiyou (识油)**. OpenCode is
MIT licensed; the root `LICENSE` stays as it is, and the client's About page shows the attribution and the license text.

The rebrand is kept small and in a few places so upstream syncs stay easy. Fork-only code is marked with a `shiyou:`
comment wherever it touches an upstream file.

OpenCode's desktop is the Rust app in `packages/desktop` since v2.6. shiyou adds to it in four ways, the first ones
preferred:

1. **Server plugins**, `packages/shiyou`: what the server has to do differently.
2. **A desktop plugin**, `packages/desktop/plugins/shiyou`: what shiyou adds to OpenCode's Settings pages, in plain
   CommonJS.
3. **A string layer**, `packages/desktop/crates/opencode-i18n/locales/shiyou`: the app's name in its texts.
4. **Edits in OpenCode's Rust files**, as `if SHIYOU` (`opencode_ui::shiyou::SHIYOU`) or a `shiyou:` comment, with
   OpenCode's code left beside them where that is possible. `git grep -l shiyou packages/desktop` lists them.

## Artwork

- `brand/shiyou.svg` is the source drawing: the mark and the 识油 wordmark.
- `packages/desktop/crates/opencode-ui/src/shiyou.rs` draws it in the app, wherever OpenCode's wordmark stood.
- `bun brand/generate-icons.ts` regenerates the app icons in `packages/desktop/apps/desktop/assets` from
  `brand/shiyou.svg`. It needs Google Chrome (or `CHROMIUM_PATH`). After a new drawing, replace
  the SVG, update the paths in `shiyou.rs`, and run the script.

## Name and copy

- `bun brand/generate-strings.ts` writes the string layer. Its `KEYS` are the strings whose "OpenCode" means the
  desktop app; it renames them in every language, for the app and its built-in plugins. Copy about the OpenCode server
  and CLI, the OpenCode Go, Console and Zen services, and the trademark keeps the OpenCode name. Run it after an
  upstream sync: a test in `packages/shiyou` fails while the layer is out of date, and the script lists the strings that
  still say OpenCode.
- The name is "shiyou", and "识油" while the interface is in Chinese, simplified or traditional. The script follows that
  rule for the catalogs; window titles, the About page and the default theme's label call `name()` in
  `crates/opencode-ui/src/shiyou.rs`. Ids, folders, file names and the installed app's own name stay "shiyou".

## Removed from the app

- Links to opencode.ai, the OpenCode docs, Discord and GitHub, the feedback form, and tips about OpenCode's services.
  The About page is shiyou's own (`features/settings/src/pages/about/shiyou.rs`).
- The updater, which installs official OpenCode releases over the app, and the usage plugin, which shows OpenCode Go and
  Console budgets (`EXCLUDED_PLUGINS`; `apps/desktop/build.rs` leaves them out of a packaged build).
- Pairing: the plugin behind Settings → Pairing, with its Pair device command, remote access and Keep screen active,
  is left out the same way. Adding another OpenCode server still takes that server's pairing link.
- OpenCode's preset providers: Settings → Providers of the app's own server has no Popular providers and no "Show more
  providers", and whatever opens OpenCode's connect list (`/connect`, the model picker, Home's tip) opens that page
  instead. A preset provider that is connected already, or that the server finds a key for in the environment, stays
  listed and can be disconnected. Another computer's server keeps OpenCode's page.
- The browser app: the CLI is built with `--skip-web-ui`, so shiyou's server has no page to open in a browser.
- The `generate_image` and `generate_video` tools, until the user configures an image or video model: one listed under
  its provider in a config file (`"type": "image"` or `"video"` for a model the catalog doesn't know), or named in
  `experimental.image_generate.model` or `experimental.video_generate.model`. OpenCode offers the tools for the
  catalog's models too, which come along with a key in the environment or a custom provider whose ID is a catalog one,
  such as `openai`. The check is in `packages/core/src/tool/plugin/explicit-models.ts`: a plugin can't read which
  models the config names.

## OpenCode's own services are off

shiyou turns off OpenCode's own sign-in and models: the OpenCode Console and OpenCode Go sign-ins, OpenCode Zen with
its free models ("OpenCode Free"), and the providers a Console workspace adds. Their code stays in place.
`shiyou.hide-opencode` (`packages/shiyou/src/hide-opencode`) removes those integrations and providers from shiyou's own
server, so no list in the app shows them and the server never falls back to a free OpenCode model.

shiyou also asks no outside service anything by itself:

- The server keeps to the model catalog bundled at build time: it never fetches `models.opencode.ai` (at start and
  every 5 minutes in OpenCode). A server started by the desktop has `SHIYOU_SERVER_PORT`, which
  `packages/cli/src/server-process.ts` reads. Model details for new models arrive with the next shiyou release.
- The browser engine downloads from `opencode.ai/update` only when a browser page needs it, never quietly after launch,
  and a page never checks for a newer one (`workspace/lifecycle/launch/mod.rs`, `crates/browser-pane/src/sidecar.rs`).
  So the first page on a fresh install waits for the download.
- A link's icon in a reply comes from the site itself (`https://<host>/favicon.ico`), not Google's favicon service
  (`crates/session-view/src/images/markdown.rs`), as the Sources tiles already did. A site without one shows none.

- Git references a config names (`references` with a `repository`) are left out of the list, so the server never
  clones them or fetches them every day (`packages/core/src/reference.ts`; `startedByShiyou` in
  `packages/util/src/shiyou-user-env.ts`). References to a local folder stay. A plugin can't do this: the server
  starts cloning as soon as a project's config loads, before plugins have loaded.

What still goes out does so because the user did something: a provider, MCP server, web search or fetch, a browser
page, an Office preview (its engine and CJK fonts), an SSH or WSL server, a plugin named in config, a bundled skill at
work (Impeccable downloads its engine from GitHub at its first use).

## The server plugins

`packages/shiyou` holds four plugins for shiyou's server. `bun run build` there bundles each into one file in
`dist-plugins`, which is committed: the desktop embeds the files and copies them into
`<app data>/server/config/opencode/plugins/` each time it starts the server
(`apps/desktop/src/workspace/servers/sidecar/shiyou.rs`). A test fails when a bundle is older than its source. A fifth
file there, `shiyou-skill-creator.js`, is another project's plugin (see "Bundled skills").

The desktop plugin talks to them over three RPCs, `shiyou.providers`, `shiyou.mcp-config` and `shiyou.skills`, always on
the app's own server.

### Its place in Settings

The desktop plugin has no pages of its own: it adds to OpenCode's Providers page and to the MCPs and Skills tabs of
Extensions. OpenCode's plugin contract lets a plugin add a section only to Preferences and Servers, so shiyou adds
three host pages to it (`page: "providers" | "mcps" | "skills"`) and `renderRow`, which draws controls at the end of
one of the host's own rows. `renderActions` goes in the page's header, and `render` gets the rows' ids, so a section
lists what the host's rows leave out. The host's side is
`features/settings/src/pages/shiyou.rs` and `apps/desktop/src/plugin_host/ui/shiyou.rs`; the contract is
`crates/opencode-plugin-spec/contract.json`, whose `shiyou:` entries need `cargo run -p opencode-plugin-spec --
--write` after a sync that changes it. They are drawn only while Settings shows the app's own server.

### Model providers

With OpenCode's services off, users bring their own models. **Settings → Providers** adds providers with their own
API: a name and ID, the API format (OpenAI Chat Completions, OpenAI Responses or Anthropic Messages), the base URL,
the API key, and models with a thinking setting (Follow model, Off, Low, Medium, High or Custom) and optional context
and output limits. "Fetch model list" asks the API's `/models` for IDs to add.

- `shiyou.providers` writes `<app data>/server/config/opencode/shiyou-providers.json`, a plain config document in the
  server's `providers` format (`toConfig` in `packages/shiyou/src/providers/model.ts`). The file is the only store, so
  API keys sit there in plain text, readable only by the user (mode 0600).
- The desktop starts the server with `OPENCODE_CONFIG` pointing at that file. The server loads it like any config and
  watches it, so a saved change reaches every open project without a restart. Project config still overrides it.
- Thinking: Follow model, the default, sends no reasoning settings, so the model thinks as it does by default. A set
  level (Low, Medium, High, or a Custom value: any effort the API accepts such as `minimal` or `xhigh`, or for
  Anthropic a thinking budget in tokens) is the model's own settings, which the composer's Default variant uses.
  Unless thinking is Off, the composer also offers Low, Medium and High, plus a custom effort. OpenAI formats let the
  server spell the variants (`reasoningEffort`); Anthropic-compatible models get budgeted `thinking` variants written
  by the plugin, below the output limit.
- The user's own `OPENCODE_CONFIG` travels in `SHIYOU_USER_CONFIG`, and `restoreUserConfig`
  (`packages/util/src/shiyou-user-env.ts`) hands it back right after `packages/cli/src/server-process.ts` reads it, so
  terminals and tools the server starts never load shiyou's providers.

While there is no model to use, as on a new install, a popup says so and opens Add provider (`setup.js` in the desktop
plugin). It shows once each time the app runs, until the window's model list or shiyou's own server has a model, so a
key the server finds in the environment counts too. The desktop starts a plugin it has seen before only at its first
use; `background` in `apps/desktop/src/plugin_host/runtime/boot.rs` starts this one once after each launch for the
check, which no plugin can ask for itself.

### MCP servers

Because the server's global configuration lives in `<app data>/server/config/opencode/opencode.json(c)`, OpenCode's own
guidance points at the wrong file: its built-in `opencode` skill tells the agent the global config is
`~/.config/opencode/opencode.json(c)` and to add MCP servers with `opencode mcp add`, which from the agent's shell (where
the user's `XDG_*` are back) writes the user's own OpenCode configuration. `shiyou.mcp-config`
(`packages/shiyou/src/mcp`) fixes both sides. It finds the config folder from its own location, and:

- rewrites the `opencode` skill: a first section that names shiyou's config file and server log and says `opencode`
  shell commands reach the user's OpenCode, not shiyou; OpenCode's paths replaced where the guide spells them out; and an
  MCP section that edits shiyou's file directly. The first section still holds when an upstream sync moves the text the
  replacements look for (`packages/shiyou/test/mcp-plugin.test.ts` reads the real skill and fails when it moves);
- adds the `shiyou_mcp_status` tool (`tools.shiyou.mcp_status` in Code Mode), so the agent can check what it configured
  without `opencode mcp list`;
- lists, saves and removes servers for **Settings → Extensions → MCPs**, with a form for local commands and remote URLs
  (name, command or URL, environment variables or headers, enabled). Edits go through jsonc-parser, so comments, other
  settings and the fields the form doesn't show (`timeout`, `oauth`, `codemode`…) stay.

The file is the one OpenCode's own config writer edits: `opencode.jsonc`, or `opencode.json` when only that one exists.
The server reloads it on save, so servers added from Settings or by the agent connect without a restart.

### Skills

**Settings → Extensions → Skills** imports a skill from its zip and deletes it again. `shiyou.skills`
(`packages/shiyou/src/skills`) unpacks the zip into `<app data>/server/config/opencode/skills/<name>`, where the
server finds it like any global skill, without a restart. Only skills in that folder can be deleted there: those from
a project, `~/.claude` or `~/.agents` belong to other tools too.

- The zip holds one skill: a `SKILL.md` with a `name` and `description`, at its root or in a folder. Links, names that
  leave the folder, encrypted entries and oversized zips are refused. An import of a skill that is there already asks
  before it replaces the whole folder.
- A skill can carry an `env.json` beside its `SKILL.md`. Despite the name it holds one `KEY=VALUE` per line, with `#`
  comments; a flat JSON object works too. Its variables are set for the shell commands that run in that skill: in its
  folder, or naming a path inside it (a hook on the server's `shell` `create.before`). Other commands don't get them, so
  two skills can use the same name. When the agent loads the skill, it is told which variables are set, never their
  values.

### Bundled skills

shiyou ships open source skills: Anthropic's docx, pptx, xlsx and pdf, opencode-skill-creator, Chrome's Modern Web
Guidance, Superpowers, Matt Pocock's skills, Impeccable, Archify, Cloudflare's security audit and MinerU. They are in
`packages/shiyou/skills`, one folder each, with their license and a `SOURCE.txt` that names the exact version and what
shiyou changed. `script/skills-sources.ts` lists the versions and the changes. To update a skill, change its version
there and run `bun run skills` in `packages/shiyou`, which writes the whole folder again; it fails when a change no
longer finds its place. Never edit the folder by hand.

- Both package scripts in `.github/shiyou` copy the folder beside the CLI. The desktop names it in `SHIYOU_SKILLS` when
  it starts the server, and `shiyou.skills` adds the skills from there (`packages/shiyou/src/skills/bundled.ts`), where
  they are installed. A skill of the user's with the same ID, in any place the server reads, is used instead.
- What the skills need is not included: Python, Node.js, LibreOffice, Pandoc, Poppler, MinerU, Impeccable's engine. The
  Office, PDF, MinerU and Impeccable skills tell the agent to ask before it installs or downloads it.
- Usage reports, update checks and remote images of their tools are off: `shiyou.skills` sets each tool's own variable
  for shell commands, unless the user has set it. Modern Web Guidance reads its guides from its folder instead of
  running its npm package.
- `using-superpowers` starts only when the user asks for it, since it makes the agent look for a skill before every
  answer.
- opencode-skill-creator's skill calls tools of its own plugin. `script/skill-creator.ts` builds that plugin from its
  source into `dist-plugins`, without its update check, and has its evaluations run on shiyou's server.
- Left out for its license: Archify's Vue.js logo, which allows no commercial use. MinerU's license adds terms to Apache
  2.0: above 100 million monthly users or USD 20 million monthly revenue it needs a commercial license, and an online
  service has to say it uses MinerU.

## Identity

The desktop app is `shiyou` (`com.shiyou.desktop`, with `.beta`, `.dev` and, for a local build, `.local`) and registers
the `shiyou://` scheme, so it installs beside an OpenCode desktop app. See `apps/desktop/scripts/build-app.sh` (macOS),
`crates/win-install/src/product.rs` (Windows) and `apps/desktop/src/workspace/system/{dirs,install}.rs`. The Windows
setup replaces an installed Electron shiyou (up to 2.2.8) and leaves its data.

## Its own server

shiyou never shares a background server, sessions, sign-ins or config with an installed OpenCode. Its bundled server
keeps everything under `<app data>/com.shiyou.desktop/server/{data,config,cache,state}`, the folder the Electron shiyou
used, and listens on its own port (`0x51C0` for shiyou, `0x51C1` for Beta, `0x51C2` for Dev; OpenCode uses `0xC0DE`). So
shiyou never reads OpenCode's sessions, and never adopts, restarts or replaces an OpenCode server. See
`crates/opencode-kit/src/shiyou.rs`.

The server gets those folders through `XDG_*`, which any CLI binary honors. The user's own `XDG_*` values travel along
in `SHIYOU_USER_XDG`, and `packages/util/src/shiyou-user-env.ts` hands them back once the server has read its roots, so
terminals and tools started from shiyou keep the user's folders (an unset value comes back empty, which XDG reads as
unset). That step lives in this fork's CLI, so a package must hold the CLI built from this repository: with OpenCode's
own the separation stays, but terminals see shiyou's server folders.

A server the user adds in the app, over SSH or in a WSL distribution, is that machine's own OpenCode, as in OpenCode's
desktop. `SHIYOU_SERVER_URL` and `SHIYOU_SERVER_PASSWORD` point the app at another server, like `--server`; OpenCode's
`OPENCODE_SERVER_*` have no effect on it.

Still shared on purpose: project files (`.opencode/` in a repository), `~/.claude` and `~/.agents`, and an
`OPENCODE_CONFIG_DIR` or `OPENCODE_DB` set in your shell.

## Syncing with OpenCode

Merge an upstream **release tag** into a branch, not `dev`. Then:

1. `bun install`, and `bun run build` in `packages/shiyou`.
2. `bun brand/generate-strings.ts`, and look through the strings it lists.
3. `bun run check` at the root, and `bun test` in `packages/shiyou`, `packages/util` and `packages/ai`.
4. In `packages/desktop`: `scripts/guardrails.sh`, `scripts/clippy.sh`, and
   `cargo build --locked --profile dev-fast -p opencode-desktop --no-default-features --features knobs`. The first build
   downloads Zig and Ghostty's source, which fails behind some proxies: unset `HTTPS_PROXY` for it.
5. Look at the app with separate folders: `RUNE_DIRS_ROOT=<empty folder> target/dev-fast/opencode-desktop --live`.

The server upgrades its database on first start, and an older shiyou can't open it afterwards.

## Releases

`.github/workflows/shiyou-release.yml` builds this fork's CLI and the desktop client and publishes a GitHub Release
tagged `shiyou-v<version>` with the macOS Apple Silicon DMG and the Windows x64 installer. To release, put the new
version in `.github/shiyou/RELEASE`, describe it under a `## <version>` heading in `.github/shiyou/RELEASE_NOTES.md`
and merge both to dev. The workflow publishes that section as the release's "What's new", and stops before building if
it is missing. Merging a later change to the section updates the published release. Pushing a `shiyou-v<version>` tag or
**shiyou-release → Run workflow** in the Actions tab works too, and its `build_only` option builds the installers of any
branch without publishing them. It needs no secrets, so the builds are unsigned: the macOS app is ad-hoc signed and not
notarized. `.github/shiyou/package-macos.sh` and `package-windows.ps1` make the packages, and work on a computer of that
system too.

Upstream's own workflows stay in place for easy syncs. `shiyou-disable-upstream-workflows.yml` turns them off in the
fork (they triage and close pull requests, publish to OpenCode's channels, or need upstream's runners) and cancels
their unfinished runs. It runs on every push to dev that changes a workflow, so a sync that adds one turns it off too.
