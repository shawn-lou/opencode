// shiyou: a plugin for shiyou's bundled server that points the agent and the client at the configuration file the
// server really reads. shiyou's server keeps its global configuration under shiyou's own app data (see
// packages/desktop/apps/desktop/src/workspace/servers/sidecar/shiyou.rs), but OpenCode's built-in "opencode" skill
// tells the agent it lives in ~/.config/opencode and to add MCP servers with `opencode mcp add`, which from the agent's
// shell writes the user's own OpenCode configuration, a file shiyou never reads. This plugin:
//
// - rewrites that skill with shiyou's paths and an MCP section that edits the right file,
// - adds the `shiyou_mcp_status` tool, so the agent can check what it configured without the OpenCode CLI,
// - registers the `shiyou.mcp-config` RPC, which the desktop's Settings › MCP servers page (the `shiyou-mcp` desktop
//   plugin) lists, saves and removes servers through.
//
// `bun run build` bundles this file; the desktop copies the bundle into the server's plugins folder each time it
// starts the server, so edits made there are replaced.

import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { Schema } from "effect"
import type { Plugin } from "@opencode/plugin"
import { json } from "../json"
import {
  draftOf,
  editedFields,
  McpDraft,
  McpDraftErrors,
  readDocument,
  removeServer,
  validateDraft,
  writeServer,
} from "./config"

const schema = Schema.toStandardSchemaV1

/** Why a save or removal did not happen: what is wrong with the draft, or a file that does not parse. */
const Refused = Schema.Struct({
  ok: Schema.Literal(false),
  errors: Schema.optional(McpDraftErrors),
  broken: Schema.optional(Schema.Boolean),
})

const Saved = Schema.Union([Schema.Struct({ ok: Schema.Literal(true), name: Schema.String }), Refused])

/** The servers of the global configuration file, as the settings page edits them. */
export const McpConfigRpc = {
  id: "shiyou.mcp-config",
  methods: {
    list: {
      input: schema(Schema.Struct({})),
      output: schema(Schema.Struct({ file: Schema.String, broken: Schema.Boolean, servers: Schema.Array(McpDraft) })),
    },
    /** Adds a server, or with `original` changes the one saved under that name. */
    save: {
      input: schema(Schema.Struct({ original: Schema.optional(Schema.String), draft: McpDraft })),
      output: schema(Saved),
    },
    remove: { input: schema(Schema.Struct({ name: Schema.String })), output: schema(Saved) },
  },
  events: {},
} as const

type Saved = typeof Saved.Type

type Paths = { readonly file: string; readonly log: string }

// The global configuration folder. The server loads global plugins from its `plugins` folder, where the desktop
// installs this file.
const directory = path.dirname(path.dirname(fileURLToPath(import.meta.url)))

// Changes run one at a time, each on the text the one before left. Every project of the server shares this module.
const queue = { tail: Promise.resolve() }

const plugin: Plugin.Plugin = {
  id: "shiyou.mcp-config",
  setup: async (ctx) => {
    const paths: Paths = { file: await configFile(), log: logFile() }

    await ctx.skill.transform((editor) => {
      editor.update("opencode", (skill) => {
        skill.description = describe(skill.description ?? "")
        skill.content = guide(skill.content, paths)
      })
    })

    await ctx.tool.transform((editor) => {
      editor.namespace({
        name: "shiyou",
        description: "Tools for shiyou (识油), the desktop app this agent runs in.",
      })
      editor.add({
        name: "mcp_status",
        description:
          "List the MCP servers shiyou's server knows, with each one's connection status and error, and which of them shiyou's global configuration file defines. Use it to check MCP servers after editing the configuration; never run `opencode mcp list`.",
        input: { type: "object", additionalProperties: false },
        options: { namespace: "shiyou", codemode: true },
        execute: async () => {
          const file = await configFile()
          const document = readDocument(await readText(file))
          const configured = document.status === "ready" ? [...document.servers.keys()] : []

          const listed = (await ctx.mcp.list()).data.map((server) => ({
            name: server.name,
            status: server.status.status,
            // JSON leaves out an absent error.
            error: "error" in server.status ? server.status.error : undefined,
            inGlobalConfig: configured.includes(server.name),
          }))

          const missing = configured
            .filter((name) => !listed.some((server) => server.name === name))
            .map((name) => ({ name, status: "not loaded yet", inGlobalConfig: true }))

          return { content: JSON.stringify({ configFile: file, servers: [...listed, ...missing] }, null, 2) }
        },
      })
    })

    await ctx.rpc.register(McpConfigRpc, {
      list: async () => {
        const file = await configFile()
        const document = readDocument(await readText(file))

        return {
          file,
          broken: document.status === "broken",
          servers:
            document.status === "ready" ? [...document.servers].map(([name, saved]) => draftOf(name, saved)) : [],
        }
      },
      save: ({ original, draft }) =>
        change((text) => {
          const document = readDocument(text)

          if (document.status === "broken") return { result: { ok: false, broken: true } }

          // The edited server was removed or renamed meanwhile, so this adds it again.
          const edited = original !== undefined && document.servers.has(original) ? original : undefined
          const taken = new Set([...document.servers.keys()].filter((name) => name !== edited))
          const valid = validateDraft(draft, taken, original)

          if (!valid.ok) return { result: { ok: false, errors: json(valid.errors) } }

          const fields =
            edited === undefined
              ? valid.fields
              : editedFields(draft, draftOf(edited, document.servers.get(edited)), valid.fields)

          return {
            text: writeServer(text, { original: edited, name: valid.name, fields }),
            result: { ok: true, name: valid.name },
          }
        }),
      remove: ({ name }) =>
        change((text) => {
          const document = readDocument(text)

          if (document.status === "broken") return { result: { ok: false, broken: true } }

          // Someone else already removed it: the file is as the user wants it.
          if (text === null || !document.servers.has(name)) return { result: { ok: true, name } }

          return { text: removeServer(text, name), result: { ok: true, name } }
        }),
    })
  },
}

export default plugin

/** What a change does with the file's text: the new text, if any, and what the client gets back. */
type Change = { readonly text?: string; readonly result: Saved }

/** Applies one change to the file as it is now, so an edit the agent or an editor saved meanwhile is kept. */
function change(update: (text: string | null) => Change) {
  const run = queue.tail.then(async () => {
    const file = await configFile()
    const next = update(await readText(file))

    if (next.text === undefined) return next.result

    // An edit that would leave the file unreadable is never written.
    if (readDocument(next.text).status === "broken") return { ok: false, broken: true } as const

    await write(file, next.text)

    return next.result
  })

  queue.tail = run.then(
    () => undefined,
    () => undefined,
  )

  return run
}

// Writes beside the file, then renames over it, so the server's watcher never reads half a file.
async function write(file: string, text: string) {
  const temporary = `${file}.${process.pid}.${Date.now()}.tmp`

  await mkdir(path.dirname(file), { recursive: true })

  try {
    // A server's variables and headers can hold keys, so a new file is private. An existing one keeps its mode.
    await writeFile(temporary, text, { mode: (await modeOf(file)) ?? 0o600 })
    await rename(temporary, file)
  } catch (error) {
    await rm(temporary, { force: true })

    throw error
  }
}

/**
 * The global configuration file the server reads last, which OpenCode's own config writer edits too:
 * `opencode.jsonc`, or `opencode.json` when only that one exists.
 */
async function configFile() {
  const jsonc = path.join(directory, "opencode.jsonc")
  const json = path.join(directory, "opencode.json")

  if (await isFile(jsonc)) return jsonc

  if (await isFile(json)) return json

  return jsonc
}

/** The server's log, under the data root shiyou starts it with beside the config root (`<server>/{config,data}`). */
function logFile() {
  return path.join(path.dirname(path.dirname(directory)), "data", "opencode", "log", "opencode.log")
}

function describe(description: string) {
  if (description.includes("OpenCode itself"))
    return description.replace(
      "OpenCode itself",
      "shiyou (识油), the desktop app built on OpenCode, or OpenCode itself",
    )

  return `Use this skill for any question about shiyou (识油), the desktop app built on OpenCode. ${description}`
}

const MCP_SECTION = /^## \[MCP servers\]\([^)]*\)\n[\s\S]*?(?=^## )/m

/**
 * The skill's guide with shiyou's paths: a first section that names them, OpenCode's paths replaced where the guide
 * spells them out, and an MCP section that edits shiyou's file. When an upstream change moves the text these
 * replacements look for, the first section still names the right paths, and the MCP section follows it.
 */
function guide(content: string, paths: Paths) {
  const replaced = content
    .replaceAll("`~/.config/opencode/opencode.json(c)`", `\`${paths.file}\``)
    .replaceAll("`~/.local/share/opencode/log/opencode.log`", `\`${paths.log}\``)

  const found = MCP_SECTION.test(replaced)
  const body = found ? replaced.replace(MCP_SECTION, mcpSection(paths)) : replaced
  const intro = introSection(paths) + (found ? "" : mcpSection(paths))
  // Before the first section, so the guide's opening paragraphs stay under its title.
  const first = body.search(/^## /m)

  if (first === -1) return `${body.trimEnd()}\n\n${intro}`

  return body.slice(0, first) + intro + body.slice(first)
}

function introSection(paths: Paths) {
  return `## shiyou (识油)

You are running in shiyou (识油), a desktop app built on OpenCode. shiyou runs its own OpenCode server, which keeps
its configuration, sessions, sign-ins and logs apart from any OpenCode installed on this computer. Wherever this guide
or the OpenCode documentation names OpenCode's own folders, use shiyou's instead:

- Global configuration: \`${paths.file}\`. It replaces \`~/.config/opencode/opencode.json(c)\` (and
  \`$XDG_CONFIG_HOME/opencode/\`) and applies to every project in shiyou. Edit \`opencode.json\` in the same folder
  instead only when that file exists and \`opencode.jsonc\` does not.
- Server log: \`${paths.log}\`.
- Project configuration works as in OpenCode: \`opencode.json(c)\` or \`.opencode/opencode.json(c)\` in the project.

Never change \`~/.config/opencode/\` for shiyou: it holds the user's own OpenCode configuration, which shiyou does not
read. \`opencode\` commands run from the shell (\`opencode mcp\`, \`opencode service\`, \`opencode api\` and the rest)
reach that OpenCode installation, not shiyou's server, so do not use them to inspect or change shiyou.

`
}

function mcpSection(paths: Paths) {
  return `## MCP servers

Configure MCP servers under \`mcp.servers\` in shiyou's global configuration file, \`${paths.file}\`, so they are
available in every project. Only when the user explicitly wants a server limited to one project, put it in that
project's \`opencode.json(c)\` or \`.opencode/opencode.json(c)\` instead. The user can also add, edit and remove the
global ones in shiyou under Settings › MCP servers, which writes the same file.

Edit the file directly with your file tools. Read it first and keep every unrelated setting; create it when it is
missing. Each server is keyed by its name. A local server runs a command; a remote server is a URL:

\`\`\`jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "servers": {
      "filesystem": {
        "type": "local",
        "command": ["npx", "-y", "@modelcontextprotocol/server-filesystem", "/path/to/folder"],
        "environment": { "EXAMPLE_VARIABLE": "value" },
      },
      "docs": {
        "type": "remote",
        "url": "https://mcp.example.com/mcp",
      },
    },
  },
}
\`\`\`

Set \`"disabled": true\` on a server to keep it configured but not connected. Never use the V1 shape, with servers
directly under \`mcp\`. Do not run \`opencode mcp add\`, \`opencode mcp list\` or \`opencode mcp auth\`: from the shell
they read and write the user's own OpenCode configuration, not shiyou's.

The server reloads the file when it is saved, so don't tell the user to restart shiyou. Then check the result with the
\`shiyou_mcp_status\` tool (in Code Mode, \`tools.shiyou.mcp_status\` inside \`execute\`): it lists every MCP server
with its status and error, and which ones the global configuration file defines. A server can take a few seconds to
connect.

Remote servers use OAuth by default. If a server needs authentication, tell the user to sign in from Settings ›
Extensions › MCPs, or from the MCPs dialog (\`/mcp\` in the composer). Report the server as configured but awaiting
sign-in until its status says it is connected.

OAuth credentials are stored outside the configuration. Do not ask for or store an API key when the server supports
OAuth. Use header-based credentials only when OAuth is unavailable or the user explicitly requires them, and use an
environment substitution such as \`{env:MCP_API_KEY}\` instead of writing a secret into the configuration.

`
}

async function readText(file: string) {
  return readFile(file, "utf8").catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return null
    throw error
  })
}

async function modeOf(file: string) {
  return stat(file).then(
    (info) => info.mode & 0o777,
    () => undefined,
  )
}

async function isFile(file: string) {
  return stat(file).then(
    (info) => info.isFile(),
    () => false,
  )
}
