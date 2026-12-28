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

### Windows intranet builds

Windows x64 releases include the Office and Chromium engines and the CJK fonts. The application loads them from
its install directory. A missing engine requires a repair from the installer. A chat never fetches link icons or
remote Markdown images. The settings server uses the build's model catalog. Project configuration can reference
local folders and plugins. The server skips Git references, package installs and plugin update checks.

The Windows build sets `SHIYOU_INTRANET_BUILD=1` when compiling the CLI. Its HTTP transport forwards model,
MCP and WebFetch requests through a loopback proxy that connects to checked private addresses. The desktop
also checks resolved addresses. The embedded browser accepts loopback and literal private IPs. Public search,
SSH and WSL plugins are disabled. See [the deployment guide](../.github/shiyou/INTRANET.md) for network ranges,
DNS and the optional Windows policy for a dedicated account.

Arbitrary executables can use independent network stacks. A site requiring enforced isolation for every child
process must restrict network egress at the endpoint or gateway, including internal relays and DNS.
The per-user installer makes no global firewall changes. The older macOS releases do not have these controls.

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
Guidance, Superpowers, Matt Pocock's skills, Impeccable, Archify and Cloudflare's security audit. They are in
`packages/shiyou/skills`, one folder each, with their license and a `SOURCE.txt` that names the exact version and what
shiyou changed. `script/skills-sources.ts` lists the versions and the changes. To update a skill, change its version
there and run `bun run skills` in `packages/shiyou`, which writes the whole folder again; it fails when a change no
longer finds its place. Never edit the folder by hand.

- Both package scripts in `.github/shiyou` copy the folder beside the CLI. The desktop names it in `SHIYOU_SKILLS` when
  it starts the server, and `shiyou.skills` adds the skills from there (`packages/shiyou/src/skills/bundled.ts`), where
  they are installed. A skill of the user's with the same ID, in any place the server reads, is used instead.
- The Windows installer includes private Python and Node runtimes, fixed document dependencies, Pandoc, Poppler,
  qpdf, English and simplified Chinese OCR, the Impeccable engine and offline SheetJS. The server prepends these
  tools to its own PATH. The LibreOffice MSI in `runtime/optional` is for offline installation by the operator.
  The bundled list no longer contains MinerU. User-installed skills are preserved.
- Usage reports, update checks and remote images of their tools are off: `shiyou.skills` sets each tool's own variable
  for shell commands, unless the user has set it. Modern Web Guidance reads its guides from its folder instead of
  running its npm package.
- `using-superpowers` starts only when the user asks for it, since it makes the agent look for a skill before every
  answer.
- opencode-skill-creator's skill calls tools of its own plugin. `script/skill-creator.ts` builds that plugin from its
  source into `dist-plugins`, without its update check, and has its evaluations run on shiyou's server.
- Archify's Vue.js logo is excluded.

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

Automatic releases from `dev` or a version tag build Windows x64 only. For a staged release, update
`.github/shiyou/RELEASE` and the matching section in `.github/shiyou/RELEASE_NOTES.md`. Run `shiyou-release.yml`
with `windows_only` and `build_only` selected. The workflow builds the CLI, desktop, Office and browser engines
and document runtime. It verifies the staged programs on Windows and uploads the unsigned installer.
Use `reuse_run` with the successful build's run ID to publish the same installer and SHA-256 at its source commit.
Only a manual run with `windows_only` cleared includes the macOS build.

Upstream's own workflows stay in place for easy syncs. `shiyou-disable-upstream-workflows.yml` turns them off in the
fork (they triage and close pull requests, publish to OpenCode's channels, or need upstream's runners) and cancels
their unfinished runs. It runs on every push to dev that changes a workflow, so a sync that adds one turns it off too.
