// shiyou: a plugin for shiyou's bundled server that manages user-installed skills in `<config>/skills`.
//
// It registers the `shiyou.skills` RPC to list, import from ZIP archives and remove skills, injects each skill's
// `env.json` variables into shell commands that target that skill's folder, and tells the agent about them when it loads
// the skill: which ones are set, and which absolute path triggers them.
//
// It also adds the skills that ship with shiyou (`bundled.ts`).
//
// `bun run build` bundles this file; the desktop copies the bundle into the server's plugins folder each time it
// starts the server, so edits made there are replaced.

import { lstat, mkdir, readdir, readFile, realpath, rename, rm, rmdir, stat, unlink, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { Option, Schema } from "effect"
import type { Plugin } from "@opencode/plugin"
import { json } from "../json"
import { addBundledSkills } from "./bundled"
import { applyEnv, commandTargetsFolder, parseEnv } from "./env"
import { parseFrontmatter, prepareSkillPackage } from "./package"
import { DEFAULT_LIMITS, readZip } from "./zip"

const schema = Schema.toStandardSchemaV1

const IMPORT_PROBLEMS = [
  "unreadable",
  "not-zip",
  "too-large",
  "unsafe",
  "no-skill",
  "many-skills",
  "frontmatter",
  "name",
  "env",
  "exists",
  "occupied",
] as const

const SkillItem = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  path: Schema.String,
  variables: Schema.Array(Schema.String),
  problem: Schema.optional(Schema.Struct({ line: Schema.Int })),
})

const ImportResult = Schema.Union([
  Schema.Struct({
    ok: Schema.Literal(true),
    id: Schema.String,
    name: Schema.String,
    variables: Schema.Array(Schema.String),
  }),
  Schema.Struct({
    ok: Schema.Literal(false),
    problem: Schema.Literals(IMPORT_PROBLEMS),
    id: Schema.optional(Schema.String),
    line: Schema.optional(Schema.Int),
  }),
])

/** Skills installed in shiyou's global config folder, as the settings page lists, imports and removes them. */
export const SkillsRpc = {
  id: "shiyou.skills",
  methods: {
    list: {
      input: schema(Schema.Struct({})),
      output: schema(Schema.Struct({ folder: Schema.String, skills: Schema.Array(SkillItem) })),
    },
    /** Unpacks a skill's zip. `replace` names the installed skill it may take the place of. */
    import: {
      input: schema(Schema.Struct({ file: Schema.String, replace: Schema.optional(Schema.String) })),
      output: schema(ImportResult),
    },
    remove: {
      input: schema(Schema.Struct({ id: Schema.String })),
      output: schema(Schema.Struct({})),
    },
  },
  events: {},
} as const

type SkillItem = typeof SkillItem.Type
type ImportResult = typeof ImportResult.Type

// The global configuration folder. The server loads global plugins from its `plugins` folder, where the desktop
// installs this file.
const directory = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const skillsFolder = path.join(directory, "skills")

// Imports and removals run one at a time. Every project of the server shares this module.
const queue = { tail: Promise.resolve() }

const plugin: Plugin.Plugin = {
  id: "shiyou.skills",
  setup: async (ctx) => {
    await ctx.rpc.register(SkillsRpc, {
      list: () => listSkills(ctx),
      import: ({ file, replace }) => serialize(() => importSkill(file, replace)),
      remove: ({ id }) => serialize(() => removeSkill(id)),
    })

    await ctx.shell.hook("create.before", async (event) => {
      await injectSkillEnv(event).catch(() => undefined)
    })

    // The user's own skills work without them, so a broken installation doesn't take those away.
    await addBundledSkills(ctx, skillsFolder).catch((error) =>
      console.error("shiyou: could not load the skills that ship with it:", error),
    )

    // On the skill tool's result, because the server adds the skills in this folder after a plugin's own transforms.
    await ctx.tool.hook("execute.after", async (event) => {
      if (event.tool !== "skill" || event.status !== "completed") return

      const note = await variablesNote(event.result.output).catch(() => undefined)

      if (!note) return

      const content = event.result.content ?? []
      const parts = typeof content === "string" ? [{ type: "text" as const, text: content }] : content
      event.result = { ...event.result, content: [...parts, { type: "text", text: note }] }
    })
  },
}

export default plugin

function serialize<A>(work: () => Promise<A>) {
  const run = queue.tail.then(work)

  queue.tail = run.then(
    () => undefined,
    () => undefined,
  )

  return run
}

async function listSkills(ctx: Plugin.Context) {
  const entries = await readSkillEntries()

  if (entries.length === 0) return { folder: skillsFolder, skills: [] }

  const serverPaths = await serverSkillPaths(ctx)
  const items: SkillItem[] = []

  for (const id of entries) {
    const folder = path.join(skillsFolder, id)
    const skillFile = path.join(folder, "SKILL.md")
    const skillText = await readExistingFile(skillFile)

    if (skillText === undefined) continue

    const frontmatter = parseFrontmatter(skillText)
    const name = frontmatter?.name || id
    const env = await readSkillEnv(path.join(folder, "env.json"))
    const real = await canonicalPath(skillFile)
    const listedPath = real ? serverPaths.get(real) : undefined

    items.push(
      json({
        id,
        name,
        path: listedPath ?? skillFile,
        variables: env.variables,
        problem: env.line !== undefined ? { line: env.line } : undefined,
      }),
    )
  }

  return { folder: skillsFolder, skills: items }
}

async function serverSkillPaths(ctx: Plugin.Context) {
  const listed = (await ctx.skill.list()).data
  const paths = new Map<string, string>()

  for (const skill of listed) {
    const real = await canonicalPath(skill.path)

    if (real) paths.set(real, skill.path)
  }

  return paths
}

async function importSkill(file: string, replace: string | undefined): Promise<ImportResult> {
  if (!path.isAbsolute(file)) return { ok: false, problem: "unreadable" }

  const info = await stat(file).catch(() => undefined)

  if (!info || !info.isFile()) return { ok: false, problem: "unreadable" }

  if (info.size > DEFAULT_LIMITS.archiveBytes) return { ok: false, problem: "too-large" }

  const bytes = await readFile(file).catch(() => undefined)

  if (!bytes) return { ok: false, problem: "unreadable" }

  const zip = readZip(bytes)

  if (!zip.ok) return { ok: false, problem: zip.problem }

  const pkg = prepareSkillPackage(zip.entries)

  if (!pkg.ok) {
    if (pkg.problem === "env") return { ok: false, problem: "env", line: pkg.line }

    return { ok: false, problem: pkg.problem }
  }

  const target = path.join(skillsFolder, pkg.id)
  const existing = await entryExists(target)

  const oldPath = existing ? await actualEntryPath(pkg.id) : undefined

  // Only a skill is ever replaced, not a folder of something else.
  if (oldPath && (await readExistingFile(path.join(oldPath, "SKILL.md"))) === undefined)
    return { ok: false, problem: "occupied", id: pkg.id }

  if (oldPath && replace !== pkg.id) return { ok: false, problem: "exists", id: pkg.id }

  const token = crypto.randomUUID()
  // Hidden names, which the server doesn't scan, so it never loads half a skill.
  const staging = path.join(skillsFolder, `.import-${token}`)
  const backup = path.join(skillsFolder, `.replace-${token}`)

  await mkdir(staging, { recursive: true })

  try {
    for (const entry of pkg.files) {
      const dest = path.join(staging, ...entry.path.split("/"))
      const mode = entry.path === "env.json" ? 0o600 : entry.executable ? 0o755 : 0o644

      await mkdir(path.dirname(dest), { recursive: true })
      await writeFile(dest, entry.bytes, { mode })
    }

    if (oldPath) await rename(oldPath, backup)

    await rename(staging, target).catch(async (error) => {
      if (oldPath) await rename(backup, oldPath)
      throw error
    })
  } finally {
    await rm(staging, { recursive: true, force: true }).catch(() => undefined)
  }

  // Only once the new one is in place: a copy that couldn't be put back is the last one there is.
  await rm(backup, { recursive: true, force: true }).catch(() => undefined)

  return { ok: true, id: pkg.id, name: pkg.name, variables: [...pkg.variables] }
}

async function removeSkill(id: string) {
  if (!isPlainFolderName(id)) return {}

  const entries = await readdir(skillsFolder).catch((): string[] => [])

  if (!entries.includes(id)) return {}

  const target = path.join(skillsFolder, id)
  const linkInfo = await lstat(target).catch(() => undefined)

  if (!linkInfo) return {}

  const manifest = await stat(path.join(target, "SKILL.md")).catch(() => undefined)

  if (!manifest?.isFile()) return {}

  if (linkInfo.isSymbolicLink()) {
    // Remove only the symbolic link itself, never the folder it points to.
    await unlink(target).catch(() => rmdir(target))
    return {}
  }

  if (linkInfo.isDirectory()) await rm(target, { recursive: true, force: true })

  return {}
}

async function injectSkillEnv(event: { command: string; cwd: string; env: Record<string, string | undefined> }) {
  const entries = await readSkillEntries()

  if (entries.length === 0) return

  const home = os.homedir()
  const context = { platform: process.platform, home }
  const input = { command: event.command, cwd: await realpath(event.cwd).catch(() => event.cwd) }
  // This file's own folder is spelled without symbolic links. A command may spell it through a home folder that is one.
  const inHome = path.relative(await realpath(home).catch(() => home), skillsFolder)
  const roots =
    inHome.startsWith("..") || path.isAbsolute(inHome) ? [skillsFolder] : [skillsFolder, path.join(home, inHome)]

  for (const id of entries) {
    const folder = path.join(skillsFolder, id)

    if (!roots.some((root) => commandTargetsFolder(input, path.join(root, id), context))) continue

    const manifest = await stat(path.join(folder, "SKILL.md")).catch(() => undefined)

    if (!manifest?.isFile()) continue

    const text = await readFile(path.join(folder, "env.json"), "utf8").catch(() => undefined)

    if (text === undefined) continue

    const parsed = parseEnv(text)

    if (parsed.variables.size > 0) applyEnv(event.env, parsed.variables, context.platform)
  }
}

const decodeLoaded = Schema.decodeUnknownOption(Schema.Struct({ directory: Schema.String }))

/** What the agent is told about the variables of a skill it loaded, when that is one of the skills here. */
async function variablesNote(output: unknown) {
  const loaded = decodeLoaded(output)

  if (Option.isNone(loaded)) return undefined

  const id = path.relative(skillsFolder, await realpath(loaded.value.directory))

  if (!isPlainFolderName(id)) return undefined

  const folder = path.join(skillsFolder, id)
  const { variables } = await readSkillEnv(path.join(folder, "env.json"))

  if (variables.length === 0) return undefined

  return `shiyou sets these environment variables from this skill's env.json for every shell command that runs in \`${folder}\` or names a path inside it: ${variables.map((name) => `\`${name}\``).join(", ")}. Use that absolute path in commands, and don't read or print env.json.`
}

function isPlainFolderName(id: string) {
  if (id.length === 0 || id === "." || id === ".." || id.startsWith(".")) return false

  if (id.includes("/") || id.includes("\\") || id.includes("\0")) return false

  return path.dirname(path.join(skillsFolder, id)) === skillsFolder
}

async function readSkillEntries() {
  const names = await readdir(skillsFolder).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return []
    throw error
  })

  return names.filter((name) => !name.startsWith(".")).toSorted((a, b) => a.localeCompare(b))
}

async function readExistingFile(file: string) {
  return readFile(file, "utf8").catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT" || error.code === "ENOTDIR" || error.code === "EISDIR") return undefined
    throw error
  })
}

async function readSkillEnv(file: string): Promise<{ readonly variables: string[]; readonly line?: number }> {
  const result = await readFile(file, "utf8").then(
    (text) => ({ status: "ok" as const, text }),
    (error: NodeJS.ErrnoException) =>
      error.code === "ENOENT" ? { status: "missing" as const } : { status: "unreadable" as const },
  )

  if (result.status === "missing") return { variables: [] }

  if (result.status === "unreadable") return { variables: [], line: 1 }

  const parsed = parseEnv(result.text)

  return { variables: [...parsed.variables.keys()], line: parsed.line }
}

async function entryExists(target: string) {
  return lstat(target).then(
    () => true,
    (error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT" || error.code === "ENOTDIR") return false
      throw error
    },
  )
}

// On case-insensitive filesystems, an existing folder may differ in letter case from `id`. Look up its exact name so
// replace removes the existing entry and restores the original spelling on rollback.
async function actualEntryPath(id: string) {
  const names = await readdir(skillsFolder).catch((): string[] => [])
  const exact = names.find((name) => name === id)

  if (exact) return path.join(skillsFolder, exact)

  const match = names.find((name) => name.toLowerCase() === id.toLowerCase())

  return path.join(skillsFolder, match ?? id)
}

async function canonicalPath(file: string) {
  const real = await realpath(file).catch(() => undefined)

  if (!real) return undefined

  return process.platform === "win32" ? real.toLowerCase() : real
}
