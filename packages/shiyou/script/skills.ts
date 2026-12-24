#!/usr/bin/env bun
// Copies the open source skills shiyou ships into `skills`, each from a fixed version of its project, with its license
// and a SOURCE.txt that names the version and what shiyou changed. The package scripts in `.github/shiyou` put that
// folder beside the app's CLI, and `src/skills/bundled.ts` adds the skills to the server. The result is committed, so
// nothing is downloaded when shiyou is built or used.
//
// To update a skill: change its version in `skills-sources.ts`, run `bun run skills` and read the diff. An edit whose
// text is gone from the new version fails the run.

import { chmod, copyFile, mkdir, rename, rm } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { $ } from "bun"
import { buildSkillCreator } from "./skill-creator"
import { SOURCES, type Edit, type SkillCopy, type Source } from "./skills-sources"

const root = path.join(import.meta.dir, "..")
const output = path.join(root, "skills")
// Kept between runs: a version never changes.
const downloads = path.join(os.tmpdir(), "shiyou-skill-sources")
const MARK = "Changed by shiyou; see SOURCE.txt."

interface Tree {
  readonly folder: string
  readonly files: readonly { readonly path: string; readonly executable: boolean }[]
}

if (import.meta.main) {
  const trees = await Promise.all(SOURCES.map((source) => retry(() => download(source))))
  await rm(output, { recursive: true, force: true })

  const listed = await Promise.all(
    SOURCES.flatMap((source, index) => source.skills.map((skill) => copy(source, skill, trees[index]))),
  )

  await Bun.write(
    path.join(output, "index.json"),
    `${JSON.stringify(
      listed.toSorted((a, b) => a.id.localeCompare(b.id)),
      null,
      2,
    )}\n`,
  )
  await buildSkillCreator(trees[SOURCES.findIndex((source) => source.name === "opencode-skill-creator")].folder)
}

async function retry<A>(work: () => Promise<A>, attempts = 4): Promise<A> {
  return work().catch((error) => {
    if (attempts === 1) throw error

    return retry(work, attempts - 1)
  })
}

async function download(source: Source): Promise<Tree> {
  const folder = path.join(downloads, `${source.name}-${source.npm ? source.npm.version : source.commit}`)

  if (!(await Bun.file(path.join(folder, "complete")).exists())) {
    const partial = `${folder}.${crypto.randomUUID()}`
    await mkdir(partial, { recursive: true })
    await (source.npm ? unpack(source.npm, partial) : checkout(source, partial))
    await Bun.write(path.join(partial, "complete"), "")
    await rm(folder, { recursive: true, force: true })
    await rename(partial, folder)
  }

  if (source.npm) {
    const unpacked = path.join(folder, "package")
    const files = await Array.fromAsync(new Bun.Glob("**/*").scan({ cwd: unpacked, dot: true }))

    return { folder: unpacked, files: files.map((file) => ({ path: slashes(file), executable: false })) }
  }

  const staged = await $`git ls-files --stage -z`.cwd(folder).text()

  return {
    folder,
    files: staged
      .split("\0")
      .filter((line) => line.length > 0)
      .map((line) => {
        const [info, file] = line.split("\t")

        if (info.startsWith("120000")) throw new Error(`${source.repo}: ${file} is a symbolic link`)

        return { path: file, executable: info.startsWith("100755") }
      }),
  }
}

async function unpack(npm: NonNullable<Source["npm"]>, folder: string) {
  const response = await fetch(`https://registry.npmjs.org/${npm.name}/-/${npm.name}-${npm.version}.tgz`)
  const bytes = await response.bytes()
  const digest = `sha512-${new Bun.CryptoHasher("sha512").update(bytes).digest("base64")}`

  if (digest !== npm.integrity) throw new Error(`${npm.name}@${npm.version} is ${digest}, expected ${npm.integrity}`)

  await Bun.write(path.join(folder, "package.tgz"), bytes)
  await $`tar -xzf package.tgz`.cwd(folder).quiet()
}

async function checkout(source: Extract<Source, { repo: string }>, folder: string) {
  const paths = [...source.licenses, ...source.skills.map((skill) => skill.from), ...(source.extra ?? [])]
  await $`git init --quiet`.cwd(folder)
  await $`git fetch --quiet --depth 1 --filter=blob:none https://github.com/${source.repo} ${source.commit}`.cwd(folder)
  await $`git -c core.autocrlf=false checkout --quiet ${source.commit} -- ${paths}`.cwd(folder)
}

async function copy(source: Source, skill: SkillCopy, tree: Tree) {
  const id = skill.id ?? path.posix.basename(skill.from)
  const target = path.join(output, id)
  const files = tree.files
    .filter((file) => file.path.startsWith(`${skill.from}/`))
    .map((file) => ({ ...file, to: file.path.slice(skill.from.length + 1) }))
    .filter((file) => !skill.exclude?.test(file.to))

  if (files.length === 0) throw new Error(`${source.name} has no files in ${skill.from}`)

  for (const file of files) await place(path.join(tree.folder, file.path), path.join(target, file.to), file.executable)

  // Beside the skill's own license, when it has one.
  for (const license of source.licenses) {
    const to = path.join(target, path.posix.basename(license))

    if (!(await Bun.file(to).exists())) await place(path.join(tree.folder, license), to, false)
  }

  for (const [name, text] of Object.entries((await skill.add?.(tree.folder)) ?? {}))
    await Bun.write(path.join(target, name), text)

  const own = typeof skill.edits === "function" ? await skill.edits(tree.folder) : (skill.edits ?? [])
  const changes: string[] = []

  // One after the other: two edits may change the same file.
  for (const edit of [...(source.edits ?? []), ...own]) {
    const names = edit.file ? [edit.file] : files.map((file) => file.to).filter((name) => name.endsWith(".md"))
    const results = await Promise.all(names.map((name) => apply(path.join(target, name), edit)))
    const touched = names.filter((_, index) => results[index])

    // An edit for every skill of a project may not concern this one.
    if (touched.length === 0 && own.includes(edit)) throw new Error(`${id}: nothing to change: ${edit.why}`)

    const change = `${touched.length > 3 ? `${touched.length} .md files` : touched.join(", ")}: ${edit.why}`

    if (touched.length > 0 && !changes.includes(change)) changes.push(change)
  }

  if (skill.left) changes.push(`Left out: ${skill.left}`)

  await Bun.write(path.join(target, "SOURCE.txt"), sourceText(source, skill, changes))

  return entry(id, await Bun.file(path.join(target, "SKILL.md")).text())
}

async function place(from: string, to: string, executable: boolean) {
  await mkdir(path.dirname(to), { recursive: true })
  await copyFile(from, to)
  await chmod(to, executable ? 0o755 : 0o644)
}

async function apply(file: string, edit: Edit) {
  const before = await Bun.file(file).text()
  const replace = edit.replace
  // A function, because `$` is special in a replacement text.
  const after = before.replaceAll(edit.find, typeof replace === "string" ? () => replace : replace)

  if (after === before) return false

  await Bun.write(file, after.includes(MARK) ? after : `${after.trimEnd()}\n${notice(file)}`)

  return true
}

/** The notice Apache 2.0 asks for in a changed file. JSON has no place for one, so SOURCE.txt alone names it. */
function notice(file: string) {
  if (/\.(?:md|html)$/.test(file)) return `\n<!-- ${MARK} -->\n`

  if (/\.(?:py|sh)$/.test(file)) return `\n# ${MARK}\n`

  if (/\.[cm]?js$/.test(file)) return `\n// ${MARK}\n`

  return ""
}

function sourceText(source: Source, skill: SkillCopy, changes: readonly string[]) {
  const from = source.npm
    ? `https://www.npmjs.com/package/${source.npm.name}/v/${source.npm.version}`
    : `https://github.com/${source.repo}/tree/${source.commit}/${skill.from}`

  return [
    `This skill ships with shiyou. It comes from ${from}`,
    `License: ${source.license}. Its terms are in this folder.`,
    ...(changes.length > 0 ? ["", "What shiyou changed:", ...changes.map((change) => `- ${change}`)] : []),
    "",
  ].join("\n")
}

/** What the server is told about a skill, read as `packages/core/src/config/plugin/skill-file.ts` reads it. */
function entry(id: string, text: string) {
  const block = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1]

  if (!block) throw new Error(`${id}/SKILL.md has no frontmatter`)

  const data = Bun.YAML.parse(block) as Record<string, unknown>

  if (typeof data.description !== "string") throw new Error(`${id}/SKILL.md has no description`)

  return {
    id,
    name: typeof data.name === "string" ? data.name : id,
    description: data.description.trim(),
    ...(data["disable-model-invocation"] === true ? { autoinvoke: false } : {}),
  }
}

function slashes(file: string) {
  return file.replaceAll(path.sep, "/")
}
