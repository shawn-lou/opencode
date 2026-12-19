import { describe, expect, test } from "bun:test"
import { chmod, mkdir, readdir, readFile, stat, symlink, writeFile } from "node:fs/promises"
import path from "node:path"
import { install } from "./lib/install"
import { buildZip, type ZipInput } from "./lib/zip"

type ListedSkill = {
  id: string
  name: string
  path: string
  variables: string[]
  problem?: { line: number }
}

type ImportReply =
  | { ok: true; id: string; name: string; variables: string[] }
  | { ok: false; problem: string; id?: string; line?: number }

type Handlers = {
  list: (input: Record<string, never>) => Promise<{ folder: string; skills: ListedSkill[] }>
  import: (input: { file: string; replace?: string }) => Promise<ImportReply>
  remove: (input: { id: string }) => Promise<Record<string, never>>
}

type ShellEvent = {
  command: string
  cwd: string
  timeout: number
  shell: string
  env: Record<string, string | undefined>
}

type ToolEvent = {
  tool: string
  status: "completed"
  result: { output?: unknown; content: { type: "text"; text: string }[] }
}

type ServerSkill = { id: string; name: string; path: string; content: string }

const skillDoc = (name: string, description = "Helps with tasks.") =>
  `---\nname: ${name}\ndescription: ${description}\n---\n\n# ${name}\n\nInstructions.\n`

async function setup() {
  const installed = await install("shiyou-skills.js")
  const registered: Handlers[] = []
  const shellHooks: Array<(event: ShellEvent) => Promise<void> | void> = []
  const toolHooks: Array<(event: ToolEvent) => Promise<void> | void> = []
  let serverSkills: ServerSkill[] = []

  await installed.plugin.setup({
    rpc: { register: async (_definition: { id: string }, handlers: Handlers) => void registered.push(handlers) },
    shell: {
      hook: async (name: string, callback: (event: ShellEvent) => Promise<void> | void) => {
        if (name === "create.before") shellHooks.push(callback)
      },
    },
    skill: {
      list: async () => ({ location: { directory: installed.root }, data: serverSkills }),
    },
    tool: {
      hook: async (name: string, callback: (event: ToolEvent) => Promise<void> | void) => {
        if (name === "execute.after") toolHooks.push(callback)
      },
    },
  })

  const rpc = registered[0]
  const onShell = shellHooks[0]
  const onTool = toolHooks[0]

  if (!rpc || !onShell || !onTool) throw new Error("the plugin did not register all hooks")

  const skillsFolder = path.join(installed.config, "skills")

  const writeArchive = async (filename: string, entries: readonly ZipInput[]) => {
    const archivePath = path.join(installed.root, filename)
    await writeFile(archivePath, buildZip(entries))
    return archivePath
  }

  return {
    ...installed,
    skillsFolder,
    rpc,
    setServerSkills: (skills: ServerSkill[]) => {
      serverSkills = skills
    },
    runShell: async (command: string, cwd: string, env: Record<string, string | undefined> = {}) => {
      const event: ShellEvent = { command, cwd, timeout: 30_000, shell: "/bin/sh", env: { ...env } }
      await onShell(event)
      return event.env
    },
    loadSkill: async (directory: string, tool = "skill") => {
      const event: ToolEvent = {
        tool,
        status: "completed",
        result: { output: { directory }, content: [{ type: "text", text: "Instructions." }] },
      }
      await onTool(event)
      return event.result.content.map((part) => part.text)
    },
    writeArchive,
  }
}

describe("shiyou skills plugin", () => {
  test("imports root and nested zips, sets file modes and lists skills with symlink realpath matching", async () => {
    await using host = await setup()

    expect(await host.rpc.list({})).toStrictEqual({ folder: host.skillsFolder, skills: [] })

    const rootZip = await host.writeArchive("root.zip", [
      { name: "SKILL.md", data: skillDoc("alpha"), mode: 0o100644 },
      { name: "env.json", data: "MODEL=Opus\nREASONING_EFFORT=HIGH\n", mode: 0o100644 },
      { name: "scripts/run.sh", data: "#!/bin/sh\necho ok\n", mode: 0o100755 },
    ])

    const nestedZip = await host.writeArchive("nested.zip", [
      { name: "repo-main/README.md", data: "outside" },
      { name: "repo-main/skills/beta/skill.md", data: skillDoc("beta"), mode: 0o100644 },
      { name: "repo-main/skills/beta/env.json", data: '{"TOKEN": "secret", "RETRIES": 2, "EMPTY": null}\n' },
      { name: "repo-main/skills/beta/examples/tpl/SKILL.md", data: skillDoc("tpl") },
    ])

    expect(await host.rpc.import({ file: rootZip })).toStrictEqual({
      ok: true,
      id: "alpha",
      name: "alpha",
      variables: ["MODEL", "REASONING_EFFORT"],
    })
    expect(await host.rpc.import({ file: nestedZip })).toStrictEqual({
      ok: true,
      id: "beta",
      name: "beta",
      variables: ["TOKEN", "RETRIES", "EMPTY"],
    })

    // Nested layout imports only the skill folder, with lowercase `skill.md` written as `SKILL.md`.
    const betaDir = path.join(host.skillsFolder, "beta")
    expect((await readdir(betaDir)).toSorted()).toEqual(["SKILL.md", "env.json", "examples"])
    expect((await readdir(host.skillsFolder)).toSorted()).toEqual(["alpha", "beta"])

    if (process.platform !== "win32") {
      const alphaDir = path.join(host.skillsFolder, "alpha")
      expect((await stat(path.join(alphaDir, "SKILL.md"))).mode & 0o777).toBe(0o644)
      expect((await stat(path.join(alphaDir, "scripts", "run.sh"))).mode & 0o777).toBe(0o755)
      expect((await stat(path.join(alphaDir, "env.json"))).mode & 0o777).toBe(0o600)
    }

    // Server spells alpha's path through a symlink; `list` matches via realpath and reports the server's spelling.
    const symlinkRoot = path.join(host.root, "config-link")
    await symlink(host.config, symlinkRoot, "junction")
    const linkedAlphaSkill = path.join(symlinkRoot, "skills", "alpha", "SKILL.md")
    host.setServerSkills([{ id: "alpha", name: "alpha", path: linkedAlphaSkill, content: "Instructions." }])

    // Strict: RPC outputs must not carry undefined optional keys, and env values must never appear.
    const listing = await host.rpc.list({})
    expect(listing).toStrictEqual({
      folder: host.skillsFolder,
      skills: [
        {
          id: "alpha",
          name: "alpha",
          path: linkedAlphaSkill,
          variables: ["MODEL", "REASONING_EFFORT"],
        },
        {
          id: "beta",
          name: "beta",
          path: path.join(betaDir, "SKILL.md"),
          variables: ["TOKEN", "RETRIES", "EMPTY"],
        },
      ],
    })
    expect(JSON.stringify(listing)).not.toContain("Opus")
    expect(JSON.stringify(listing)).not.toContain("secret")
  })

  test("handles exists, replace dropping old files, bad env lines and GBK filenames", async () => {
    await using host = await setup()

    const v1 = await host.writeArchive("v1.zip", [
      { name: "SKILL.md", data: skillDoc("tool") },
      { name: "old-only.txt", data: "v1" },
    ])
    const v2 = await host.writeArchive("v2.zip", [
      { name: "SKILL.md", data: skillDoc("tool", "Updated.") },
      { name: "new-only.txt", data: "v2" },
    ])
    const badEnv = await host.writeArchive("bad-env.zip", [
      { name: "SKILL.md", data: skillDoc("broken-env") },
      { name: "env.json", data: "GOOD=1\nnot-an-assignment\n" },
    ])
    // GBK bytes for "测试技能/SKILL.md"
    const gbkName = new Uint8Array([
      0xb2, 0xe2, 0xca, 0xd4, 0xbc, 0xbc, 0xc4, 0xdc, 0x2f, 0x53, 0x4b, 0x49, 0x4c, 0x4c, 0x2e, 0x6d, 0x64,
    ])
    const gbkZip = await host.writeArchive("gbk.zip", [{ nameBytes: gbkName, flags: 0, data: skillDoc("测试技能") }])

    expect(await host.rpc.import({ file: v1 })).toStrictEqual({
      ok: true,
      id: "tool",
      name: "tool",
      variables: [],
    })
    expect(await host.rpc.import({ file: v2 })).toStrictEqual({
      ok: false,
      problem: "exists",
      id: "tool",
    })
    // The zip changed since the user agreed to replace another skill.
    expect(await host.rpc.import({ file: v2, replace: "another" })).toStrictEqual({
      ok: false,
      problem: "exists",
      id: "tool",
    })
    expect(await host.rpc.import({ file: v2, replace: "tool" })).toStrictEqual({
      ok: true,
      id: "tool",
      name: "tool",
      variables: [],
    })

    // Old files are gone and no hidden staging/backup folders remain.
    expect((await readdir(path.join(host.skillsFolder, "tool"))).toSorted()).toEqual(["SKILL.md", "new-only.txt"])
    expect(await host.rpc.import({ file: badEnv })).toStrictEqual({
      ok: false,
      problem: "env",
      line: 2,
    })
    expect(await host.rpc.import({ file: gbkZip })).toStrictEqual({
      ok: true,
      id: "测试技能",
      name: "测试技能",
      variables: [],
    })
    expect((await readdir(host.skillsFolder)).toSorted()).toEqual(["tool", "测试技能"])

    // Hand-editing a bad line into env.json surfaces `problem.line` in `list` alongside the good variable names.
    await writeFile(path.join(host.skillsFolder, "tool", "env.json"), "OK=1\nBROKEN LINE\nSECOND=2\n")
    // A manually placed skill without frontmatter falls back to its folder name.
    const manualDir = path.join(host.skillsFolder, "manual")
    await mkdir(manualDir, { recursive: true })
    await writeFile(path.join(manualDir, "SKILL.md"), "# Manual skill\n")

    const listed = (await host.rpc.list({})).skills
    expect(listed.find((item) => item.id === "tool")).toStrictEqual({
      id: "tool",
      name: "tool",
      path: path.join(host.skillsFolder, "tool", "SKILL.md"),
      variables: ["OK", "SECOND"],
      problem: { line: 2 },
    })
    expect(listed.find((item) => item.id === "manual")).toStrictEqual({
      id: "manual",
      name: "manual",
      path: path.join(manualDir, "SKILL.md"),
      variables: [],
    })

    // On case-insensitive filesystems, importing a different letter case hits `exists` and `replace` updates the casing.
    if (process.platform === "darwin" || process.platform === "win32") {
      const upper = await host.writeArchive("upper.zip", [{ name: "SKILL.md", data: skillDoc("Tool") }])
      expect(await host.rpc.import({ file: upper })).toStrictEqual({
        ok: false,
        problem: "exists",
        id: "Tool",
      })
      expect(await host.rpc.import({ file: upper, replace: "Tool" })).toStrictEqual({
        ok: true,
        id: "Tool",
        name: "Tool",
        variables: [],
      })
      expect((await readdir(host.skillsFolder)).includes("Tool")).toBe(true)
    }
  })

  test("never replaces a folder that is not a skill", async () => {
    await using host = await setup()

    const notes = path.join(host.skillsFolder, "reports", "notes.txt")
    await mkdir(path.dirname(notes), { recursive: true })
    await writeFile(notes, "keep")

    const file = await host.writeArchive("reports.zip", [{ name: "SKILL.md", data: skillDoc("reports") }])

    for (const replace of [undefined, "reports"])
      expect(await host.rpc.import({ file, replace })).toStrictEqual({ ok: false, problem: "occupied", id: "reports" })

    expect(await readFile(notes, "utf8")).toBe("keep")
  })

  test("rejects unreadable, non-zip, traversal, symlink and lying-size archives", async () => {
    await using host = await setup()

    expect(await host.rpc.import({ file: path.join(host.root, "missing.zip") })).toStrictEqual({
      ok: false,
      problem: "unreadable",
    })

    const notZip = path.join(host.root, "plain.zip")
    await writeFile(notZip, "plain text")
    expect(await host.rpc.import({ file: notZip })).toStrictEqual({ ok: false, problem: "not-zip" })

    const traversal = await host.writeArchive("traversal.zip", [
      { name: "SKILL.md", data: skillDoc("evil") },
      { name: "../outside.txt", data: "nope" },
    ])
    expect(await host.rpc.import({ file: traversal })).toStrictEqual({ ok: false, problem: "unsafe" })

    const link = await host.writeArchive("symlink.zip", [
      { name: "SKILL.md", data: skillDoc("evil") },
      { name: "secret", data: "/etc/passwd", creator: 3, mode: 0o120777 },
    ])
    expect(await host.rpc.import({ file: link })).toStrictEqual({ ok: false, problem: "unsafe" })

    const lying = await host.writeArchive("lying.zip", [
      { name: "SKILL.md", data: skillDoc("lying") },
      { name: "payload.txt", data: "A".repeat(4_000), declaredSize: 16 },
    ])
    const lyingReply = await host.rpc.import({ file: lying })
    expect(lyingReply.ok).toBe(false)
    if (!lyingReply.ok) expect(["not-zip", "too-large"]).toContain(lyingReply.problem)

    expect(await host.rpc.list({})).toStrictEqual({ folder: host.skillsFolder, skills: [] })
  })

  test("removes installed skills safely, ignoring traversal IDs and preserving symlink targets", async () => {
    await using host = await setup()

    const archive = await host.writeArchive("removable.zip", [{ name: "SKILL.md", data: skillDoc("removable") }])
    await host.rpc.import({ file: archive })

    // A non-skill folder must never be deleted.
    const notASkill = path.join(host.skillsFolder, "notes")
    await mkdir(notASkill, { recursive: true })
    await writeFile(path.join(notASkill, "readme.txt"), "keep")

    // A symlinked skill removes only the link, never its target folder.
    const externalTarget = path.join(host.root, "external-skill")
    await mkdir(externalTarget, { recursive: true })
    await writeFile(path.join(externalTarget, "SKILL.md"), skillDoc("linked"))
    await writeFile(path.join(externalTarget, "keep.txt"), "precious")
    await symlink(externalTarget, path.join(host.skillsFolder, "linked"), "junction")

    // Traversal and hidden IDs do nothing.
    for (const bad of ["../plugins", "a/b", "a\\b", ".", "..", ".hidden", "notes"])
      expect(await host.rpc.remove({ id: bad })).toStrictEqual({})

    expect(await readFile(path.join(notASkill, "readme.txt"), "utf8")).toBe("keep")
    expect(await stat(path.join(host.config, "plugins", "shiyou-skills.js"))).toBeDefined()

    expect(await host.rpc.remove({ id: "removable" })).toStrictEqual({})
    expect(await host.rpc.remove({ id: "linked" })).toStrictEqual({})

    expect(await host.rpc.list({})).toStrictEqual({ folder: host.skillsFolder, skills: [] })
    expect(await readFile(path.join(externalTarget, "keep.txt"), "utf8")).toBe("precious")
  })

  test("injects skill env scoped to each skill folder, refreshes on edit, and survives bad env files", async () => {
    await using host = await setup()

    const fooZip = await host.writeArchive("foo.zip", [
      { name: "SKILL.md", data: skillDoc("foo") },
      { name: "env.json", data: "TOKEN=from-foo\nSHARED=foo-wins\n" },
    ])
    const fooBarZip = await host.writeArchive("foo-bar.zip", [
      { name: "SKILL.md", data: skillDoc("foo-bar") },
      { name: "env.json", data: "TOKEN=from-foo-bar\n" },
    ])
    const spacedZip = await host.writeArchive("spaced.zip", [
      { name: "SKILL.md", data: skillDoc("my skill") },
      { name: "env.json", data: "SPACE_VAR=yes\n" },
    ])

    await host.rpc.import({ file: fooZip })
    await host.rpc.import({ file: fooBarZip })
    await host.rpc.import({ file: spacedZip })

    const fooDir = path.join(host.skillsFolder, "foo")
    const fooBarDir = path.join(host.skillsFolder, "foo-bar")
    const spacedDir = path.join(host.skillsFolder, "my skill")

    // Unrelated commands get nothing.
    expect(await host.runShell("echo hello", host.root, { TOKEN: "inherited" })).toEqual({ TOKEN: "inherited" })

    // Running inside `foo` overrides inherited env and never leaks `foo-bar`.
    expect(await host.runShell("python run.py", fooDir, { TOKEN: "inherited", KEEP: "1" })).toEqual({
      TOKEN: "from-foo",
      SHARED: "foo-wins",
      KEEP: "1",
    })

    // Naming `foo-bar` never triggers `foo`.
    expect(await host.runShell(`python "${fooBarDir}/run.py"`, host.root, { TOKEN: "inherited" })).toEqual({
      TOKEN: "from-foo-bar",
    })

    // Backslash-escaped spaces in the command match `my skill`.
    const escapedPath = spacedDir.replaceAll(" ", "\\ ")
    expect(await host.runShell(`python ${escapedPath}/run.py`, host.root)).toEqual({ SPACE_VAR: "yes" })

    // Editing env.json takes effect on the next command without restart, and bad lines still inject good ones.
    await writeFile(path.join(fooDir, "env.json"), "BAD LINE\nTOKEN=updated\n")
    expect(await host.runShell(`python "${fooDir}/run.py"`, host.root)).toEqual({ TOKEN: "updated" })

    // An unreadable env.json never blocks the command.
    if (process.platform !== "win32") {
      await chmod(path.join(fooDir, "env.json"), 0o000)
      try {
        expect(await host.runShell(`python "${fooDir}/run.py"`, host.root, { KEEP: "1" })).toEqual({ KEEP: "1" })
      } finally {
        await chmod(path.join(fooDir, "env.json"), 0o600)
      }
    }
  })

  test("tells the agent which variables a skill it loads has, never their values", async () => {
    await using host = await setup()

    const withVariables = await host.writeArchive("alpha.zip", [
      { name: "SKILL.md", data: skillDoc("alpha") },
      { name: "env.json", data: "MODEL=Opus\nREASONING_EFFORT=HIGH\n" },
    ])
    const plain = await host.writeArchive("plain.zip", [{ name: "SKILL.md", data: skillDoc("plain") }])

    await host.rpc.import({ file: withVariables })
    await host.rpc.import({ file: plain })

    const folder = path.join(host.skillsFolder, "alpha")
    const link = path.join(host.root, "link-config")
    await symlink(host.config, link, "junction")

    // The server may spell the folder through a symbolic link; the agent gets the spelling commands are matched with.
    for (const directory of [folder, path.join(link, "skills", "alpha")]) {
      const [text, content, ...rest] = await host.loadSkill(directory)

      expect(text).toBe("Instructions.")
      expect(rest).toEqual([])
      expect(content).toStartWith("shiyou sets these environment variables")
      expect(content).toContain(`\`${folder}\``)
      expect(content).toContain("`MODEL`, `REASONING_EFFORT`")
      expect(content).not.toContain("Opus")
    }

    // Another skill with an env.json of its own keeps its text, and so do other tools.
    const other = path.join(host.root, "project", "alpha")
    await mkdir(other, { recursive: true })
    await writeFile(path.join(other, "env.json"), "SECRET=1\n")

    expect(await host.loadSkill(other)).toEqual(["Instructions."])
    expect(await host.loadSkill(path.join(host.skillsFolder, "plain"))).toEqual(["Instructions."])
    expect(await host.loadSkill("skill://opencode")).toEqual(["Instructions."])
    expect(await host.loadSkill(folder, "read")).toEqual(["Instructions."])
  })
})
