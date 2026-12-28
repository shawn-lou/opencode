import { afterEach, describe, expect, test } from "bun:test"
import { mkdir, readdir, writeFile } from "node:fs/promises"
import path from "node:path"
import { install } from "./lib/install"

type Skill = { id: string; name: string; description?: string; autoinvoke?: boolean; path: string; content: string }

type SkillEditor = { get: (id: string) => Skill | undefined; add: (skill: Skill) => void }

type ShellEvent = { command: string; cwd: string; env: Record<string, string | undefined> }

type Tool = { name: string; execute: (input: unknown, context: unknown) => Promise<{ content: string }> }

const folder = path.join(import.meta.dir, "../skills")
const index: Omit<Skill, "path" | "content">[] = await Bun.file(path.join(folder, "index.json")).json()
const files = (await readdir(folder, { recursive: true, withFileTypes: true }))
  .filter((entry) => entry.isFile())
  .map((entry) => path.relative(folder, path.join(entry.parentPath, entry.name)).replaceAll("\\", "/"))

const inherited = process.env.SHIYOU_SKILLS

afterEach(() => {
  if (inherited === undefined) delete process.env.SHIYOU_SKILLS
  if (inherited !== undefined) process.env.SHIYOU_SKILLS = inherited
})

/** Loads the skills plugin with `skills` as the bundled folder, on a server that already has the skills in `present`. */
async function setup(skills: string, present: readonly Skill[] = []) {
  process.env.SHIYOU_SKILLS = skills
  const installed = await install("shiyou-skills.js")
  const state = new Map(present.map((skill) => [skill.id, skill]))
  const shellHooks: Array<(event: ShellEvent) => Promise<void> | void> = []

  await installed.plugin.setup({
    rpc: { register: async () => undefined },
    shell: { hook: async (_name: string, callback: (event: ShellEvent) => void) => void shellHooks.push(callback) },
    skill: {
      list: async () => ({ data: [...state.values()] }),
      transform: async (callback: (editor: SkillEditor) => void) =>
        callback({ get: (id) => state.get(id), add: (skill) => void state.set(skill.id, skill) }),
    },
    tool: { hook: async () => undefined },
  })

  return {
    ...installed,
    state,
    runShell: async (command: string, env: Record<string, string | undefined> = {}) => {
      const event: ShellEvent = { command, cwd: installed.root, env: { ...env } }
      for (const hook of shellHooks) await hook(event)
      return event.env
    },
  }
}

describe("the skills folder", () => {
  test("has every skill of the index, with its license and source", async () => {
    const folders = (await readdir(folder, { withFileTypes: true })).filter((entry) => entry.isDirectory())

    expect(index.map((skill) => skill.id).toSorted()).toEqual(folders.map((entry) => entry.name).toSorted())

    for (const skill of index) {
      const own = files.filter((file) => file.startsWith(`${skill.id}/`)).map((file) => file.slice(skill.id.length + 1))

      expect(own).toContain("SKILL.md")
      expect(own).toContain("SOURCE.txt")
      expect(own.filter((file) => /^LICENSE(\.|$)/.test(file))).not.toEqual([])
      expect(skill.description).toBeTruthy()
    }
  })

  // The setup refuses names Windows can't have, and most Windows programs refuse paths of 260 characters.
  test("fits on Windows", () => {
    const names = files.flatMap((file) => file.split("/"))

    // oxlint-disable-next-line no-control-regex
    expect(names.filter((name) => /[<>:"|?*\\\x00-\x1f]|[. ]$/.test(name))).toEqual([])
    expect(names.filter((name) => /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(name))).toEqual([])
    expect(new Set(files.map((file) => file.toLowerCase())).size).toBe(files.length)
    expect(files.filter((file) => file.length > 120)).toEqual([])
  })
})

describe("shiyou skills plugin", () => {
  test("adds the bundled skills, but not over the user's own", async () => {
    const own = { id: "tdd", name: "tdd", path: "/home/me/.claude/skills/tdd/SKILL.md", content: "Mine." }
    await using host = await setup(folder, [own])

    expect(host.state.size).toBe(index.length)
    expect(host.state.get("tdd")).toEqual(own)

    const docx = host.state.get("docx")
    expect(host.state.has("mineru")).toBe(false)
    expect(host.state.get("xlsx")).toBeDefined()
    expect(docx?.path).toBe(path.join(folder, "docx", "SKILL.md"))
    expect(docx?.content).not.toStartWith("---")
    expect(docx?.autoinvoke).toBeUndefined()
    expect(host.state.get("using-superpowers")?.autoinvoke).toBe(false)

    // The folder shiyou reads the user's skills from, not OpenCode's.
    const creator = host.state.get("opencode-skill-creator")?.content
    expect(creator).toContain(path.join(host.config, "skills"))
    expect(creator).not.toContain("~/.config/opencode")
  })

  test("still loads without them when the folder is broken", async () => {
    await using host = await setup(path.join(import.meta.dir, "no-such-folder"))

    expect(host.state.size).toBe(0)
    expect(await host.runShell("true")).toEqual({})
  })

  test("turns off what the skills' tools send, unless the user set it", async () => {
    await using host = await setup(folder)

    const quiet = {
      ARCHIFY_UPDATE_CHECK_DISABLED: "1",
      IMPECCABLE_NO_UPDATE_CHECK: "1",
      SUPERPOWERS_DISABLE_TELEMETRY: "1",
    }
    expect(await host.runShell("python -m markitdown a.pdf")).toEqual(quiet)
    expect(await host.runShell("python -m markitdown a.pdf", { ARCHIFY_UPDATE_CHECK_DISABLED: "0" })).toEqual({
      ...quiet,
      ARCHIFY_UPDATE_CHECK_DISABLED: "0",
    })
    expect(await host.runShell(`python "${path.join(folder, "docx", "scripts", "comment.py")}"`)).toEqual({
      ...quiet,
      PYTHONDONTWRITEBYTECODE: "1",
    })
    expect(await host.runShell(`"${path.join(folder, "impeccable", "scripts", "impeccable")}" doctor`)).toEqual({
      ...quiet,
      DO_NOT_TRACK: "1",
      PYTHONDONTWRITEBYTECODE: "1",
    })
  })
})

test("the skill creator's plugin has the tools its skill calls, and finds its template", async () => {
  process.env.SHIYOU_SKILLS = folder
  await using installed = await install("shiyou-skill-creator.js")
  const tools = new Map<string, Tool>()

  await installed.plugin.setup({
    location: { directory: installed.root },
    skill: { list: async () => ({ data: [] }) },
    tool: {
      transform: async (callback: (editor: { add: (tool: Tool) => void }) => void) =>
        callback({ add: (tool) => void tools.set(tool.name, tool) }),
    },
  })

  const skill = await Bun.file(path.join(folder, "opencode-skill-creator", "SKILL.md")).text()
  const called = [...skill.matchAll(/`(skill_[a-z_]+)`/g)]
    .map((match) => match[1])
    .filter((name) => name !== "skill_name")
  expect(called).not.toEqual([])
  expect(called.filter((name) => !tools.has(name))).toEqual([])

  const workspace = path.join(installed.root, "workspace")
  const outputs = path.join(workspace, "eval-0", "with_skill", "outputs")
  await mkdir(outputs, { recursive: true })
  await writeFile(path.join(outputs, "answer.txt"), "An answer to review.")
  await tools
    .get("skill_export_static_review")
    ?.execute({ workspace, outputPath: path.join(workspace, "review.html"), allowPartial: true }, {})

  expect(await Bun.file(path.join(workspace, "review.html")).text()).toContain("</html>")
})
