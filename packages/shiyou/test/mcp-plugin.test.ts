import { describe, expect, test } from "bun:test"
import { chmod, readFile, readdir, stat, writeFile } from "node:fs/promises"
import path from "node:path"
import { emptyDraft, type McpDraft } from "../src/mcp/config"
import { install } from "./lib/install"

// The skill OpenCode ships and the plugin rewrites, so an upstream sync that moves its text fails here.
const SKILL = path.join(import.meta.dir, "../../core/src/plugin/skill/opencode.md")

type Skill = { description: string; content: string }

type Tool = { name: string; execute: (input: Record<string, never>) => Promise<{ content: string }> }

type Draft = typeof McpDraft.Type

type Saved =
  | { ok: true; name: string }
  | { ok: false; errors?: Record<string, string | number | undefined>; broken?: boolean }

type Handlers = {
  list: (input: Record<string, never>) => Promise<{ file: string; broken: boolean; servers: Draft[] }>
  save: (input: { original?: string; draft: Draft }) => Promise<Saved>
  remove: (input: { name: string }) => Promise<Saved>
}

type Server = { name: string; status: { status: string; error?: string } }

// Sets the plugin up against a host that records what it registers.
async function setup(input: { skill?: Skill; servers?: Server[] } = {}) {
  const installed = await install("shiyou-mcp-config.js")
  const skill = input.skill
  const tools: Tool[] = []
  const registered: Handlers[] = []

  await installed.plugin.setup({
    skill: {
      transform: async (callback: (editor: { update: (id: string, update: (skill: Skill) => void) => void }) => void) =>
        callback({ update: (id, update) => (id === "opencode" && skill ? update(skill) : undefined) }),
    },
    tool: {
      transform: async (callback: (editor: { namespace: () => void; add: (tool: Tool) => void }) => void) =>
        callback({ namespace: () => undefined, add: (tool) => tools.push(tool) }),
    },
    mcp: { list: async () => ({ location: { directory: installed.root }, data: input.servers ?? [] }) },
    rpc: { register: async (_definition: { id: string }, handlers: Handlers) => void registered.push(handlers) },
  })

  const rpc = registered[0]

  if (!rpc) throw new Error("the plugin registered no RPC")

  return { ...installed, tools, rpc }
}

describe("shiyou MCP config plugin", () => {
  test("points the OpenCode skill at shiyou's configuration and its MCP setup", async () => {
    const skill = {
      description: "Use this skill for any question about OpenCode itself, including MCP servers.",
      content: await readFile(SKILL, "utf8"),
    }

    await using installed = await setup({ skill })
    const file = path.join(installed.config, "opencode.jsonc")

    expect(skill.description).toContain("shiyou (识油)")
    expect(skill.content).toContain(`Global configuration: \`${file}\``)
    expect(skill.content).toContain(path.join(installed.root, "server", "data", "opencode", "log", "opencode.log"))
    // shiyou's section opens the guide, ahead of OpenCode's first section.
    expect(skill.content.indexOf("## shiyou (识油)")).toBeLessThan(skill.content.indexOf("## Version policy"))
    expect(skill.content).toContain(`Global config lives at \`${file}\``)
    expect(skill.content).not.toContain("~/.local/share/opencode/log")
    // One MCP section, shiyou's, which edits the file instead of running the OpenCode CLI.
    expect(skill.content.match(/^## .*MCP servers/gm)).toEqual(["## MCP servers"])
    expect(skill.content).not.toContain("opencode mcp add <name>")
    expect(skill.content).toContain("`shiyou_mcp_status`")
  })

  test("still names shiyou's paths and MCP setup when OpenCode's guide moves the text it rewrites", async () => {
    const skill = { description: "Answers questions.", content: "# OpenCode\n\nAn index of core concepts.\n" }
    await using installed = await setup({ skill })

    expect(skill.description).toStartWith("Use this skill for any question about shiyou (识油)")
    expect(skill.content).toStartWith("# OpenCode\n\nAn index of core concepts.\n\n## shiyou (识油)")
    expect(skill.content).toContain(path.join(installed.config, "opencode.jsonc"))
    expect(skill.content).toContain("## MCP servers")
  })

  test("adds, edits and removes servers in the global configuration the server reads", async () => {
    await using installed = await setup()
    const file = path.join(installed.config, "opencode.jsonc")
    const docs = { ...emptyDraft(), name: "docs", type: "remote" as const, url: "https://x.dev/mcp" }

    expect(await installed.rpc.list({})).toEqual({ file, broken: false, servers: [] })
    expect(await installed.rpc.save({ draft: docs })).toEqual({ ok: true, name: "docs" })
    expect(await installed.rpc.list({})).toEqual({ file, broken: false, servers: [docs] })
    expect(await installed.rpc.save({ original: "docs", draft: { ...docs, name: "handbook" } })).toEqual({
      ok: true,
      name: "handbook",
    })
    expect((await installed.rpc.list({})).servers.map((server) => server.name)).toEqual(["handbook"])
    expect(await installed.rpc.remove({ name: "handbook" })).toEqual({ ok: true, name: "handbook" })
    expect(await installed.rpc.remove({ name: "handbook" })).toEqual({ ok: true, name: "handbook" })
    expect((await installed.rpc.list({})).servers).toEqual([])
    // Nothing is left beside the file.
    expect((await readdir(installed.config)).toSorted()).toEqual(["opencode.jsonc", "plugins"])
  })

  test("keeps what the agent or an editor changed in the file meanwhile", async () => {
    await using installed = await setup()
    const file = path.join(installed.config, "opencode.jsonc")
    await installed.rpc.save({ draft: { ...emptyDraft(), name: "files", command: "files-mcp" } })
    await writeFile(file, (await readFile(file, "utf8")).replace("{", '{\n  // Mine.\n  "shell": "zsh",'))

    const saves = ["a", "b", "c"].map((name) => installed.rpc.save({ draft: { ...emptyDraft(), name, command: "x" } }))
    await Promise.all(saves)

    const text = await readFile(file, "utf8")
    expect(text).toContain("// Mine.")
    expect(text).toContain('"shell": "zsh"')
    expect((await installed.rpc.list({})).servers.map((server) => server.name)).toEqual(["files", "a", "b", "c"])
  })

  test("says what is wrong with a server, and never touches a file it can't read", async () => {
    await using installed = await setup()
    const file = path.join(installed.config, "opencode.jsonc")
    const draft = { ...emptyDraft(), name: "docs", command: "docs-mcp" }
    await installed.rpc.save({ draft })

    expect(await installed.rpc.save({ draft })).toStrictEqual({ ok: false, errors: { name: "taken" } })
    await writeFile(file, '{ "mcp": ')
    expect(await installed.rpc.list({})).toEqual({ file, broken: true, servers: [] })
    expect(await installed.rpc.save({ draft })).toEqual({ ok: false, broken: true })
    expect(await installed.rpc.remove({ name: "docs" })).toEqual({ ok: false, broken: true })
    expect(await readFile(file, "utf8")).toBe('{ "mcp": ')
  })

  test("edits opencode.json when it is the only configuration file, and keeps it private", async () => {
    await using installed = await setup()
    const file = path.join(installed.config, "opencode.json")
    await writeFile(file, "{}\n")
    await chmod(file, 0o600)

    expect(await installed.rpc.save({ draft: { ...emptyDraft(), name: "a", command: "x" } })).toMatchObject({
      ok: true,
    })
    expect((await installed.rpc.list({})).file).toBe(file)
    if (process.platform !== "win32") expect((await stat(file)).mode & 0o777).toBe(0o600)
  })

  test("renames a server in place: its comments and the values the edit left alone stay as written", async () => {
    await using installed = await setup()
    const file = path.join(installed.config, "opencode.jsonc")
    await writeFile(
      file,
      `{
  "mcp": {
    "servers": {
      "docs": {
        "type": "local",
        // Keep this one pinned.
        "command": ["docs-mcp", "--stdio"],
        "environment": { "TOKEN": "  padded  " },
      },
      "files": { "type": "local", "command": ["files-mcp"] },
    },
  },
}
`,
    )
    const draft = (await installed.rpc.list({})).servers[0]

    expect(await installed.rpc.save({ original: "docs", draft: { ...draft, name: "handbook" } })).toEqual({
      ok: true,
      name: "handbook",
    })

    const text = await readFile(file, "utf8")
    expect(text).toContain("// Keep this one pinned.")
    expect(text).toContain('"environment": { "TOKEN": "  padded  " }')
    expect((await installed.rpc.list({})).servers.map((server) => server.name)).toEqual(["handbook", "files"])
  })

  test.skipIf(process.platform === "win32")("keeps a configuration file it creates private", async () => {
    await using installed = await setup()
    await installed.rpc.save({ draft: { ...emptyDraft(), name: "a", command: "x", environment: "KEY=secret" } })

    expect((await stat(path.join(installed.config, "opencode.jsonc"))).mode & 0o777).toBe(0o600)
  })

  test("tells the agent each server's status and whether the global configuration defines it", async () => {
    await using installed = await setup({
      servers: [
        { name: "docs", status: { status: "connected" } },
        { name: "project-db", status: { status: "failed", error: "spawn ENOENT" } },
      ],
    })

    const file = path.join(installed.config, "opencode.jsonc")
    await writeFile(
      file,
      '{\n  // servers\n  "mcp": { "servers": { "docs": { "type": "remote", "url": "https://x" }, "fresh": { "type": "remote", "url": "https://y" }, }, },\n}\n',
    )
    const tool = installed.tools.find((item) => item.name === "mcp_status")

    expect(JSON.parse((await tool!.execute({})).content)).toEqual({
      configFile: file,
      servers: [
        { name: "docs", status: "connected", inGlobalConfig: true },
        { name: "project-db", status: "failed", error: "spawn ENOENT", inGlobalConfig: false },
        { name: "fresh", status: "not loaded yet", inGlobalConfig: true },
      ],
    })
  })
})
