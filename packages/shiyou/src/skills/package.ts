// shiyou: pure validation and inspection of a skill archive's unpacked entries, frontmatter and naming rules.
//
// Finds the single top-level `SKILL.md` inside an archive, strips any enclosing repository directory, validates file
// paths against Windows filename restrictions, reads the name from the frontmatter, and checks any bundled `env.json`.

import { parseEnv } from "./env"
import type { ZipEntry } from "./zip"

const MAX_NAME_LENGTH = 100
const FORBIDDEN_CHARS = /[/\\:*?"<>|]/
const TRAILING_DOT_OR_SPACE = /[. ]$/
const WINDOWS_RESERVED = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i
const FORBIDDEN_SKILL_NAMES = new Set(["node_modules", "venv", "__pycache__"])

const utf8Fatal = new TextDecoder("utf-8", { fatal: true })

/** What an import reads from the frontmatter of a skill's `SKILL.md`. */
export interface SkillFrontmatter {
  readonly name: string
  readonly described: boolean
}

/** A validated skill ready to unpack into `<config>/skills/<id>`. */
export interface PreparedSkill {
  readonly ok: true
  readonly id: string
  readonly name: string
  readonly files: readonly ZipEntry[]
  readonly variables: readonly string[]
}

export type PackageProblem =
  | { readonly ok: false; readonly problem: "no-skill" | "many-skills" | "unsafe" | "frontmatter" | "name" }
  | { readonly ok: false; readonly problem: "env"; readonly line: number }

export type PackageResult = PreparedSkill | PackageProblem

/**
 * Inspects unpacked ZIP entries and extracts the single skill they contain, validating its paths, frontmatter, name
 * and optional `env.json`.
 */
export function prepareSkillPackage(entries: readonly ZipEntry[]): PackageResult {
  const manifests = entries.filter((entry) => basename(entry.path).toLowerCase() === "skill.md")

  if (manifests.length === 0) return { ok: false, problem: "no-skill" }

  const folders = manifests.map((entry) => dirname(entry.path))
  const topLevel = folders.filter((folder) => !folders.some((other) => isStrictAncestor(other, folder)))

  if (topLevel.length > 1) return { ok: false, problem: "many-skills" }

  const root = topLevel[0]
  const prefix = root === "" ? "" : `${root}/`
  const files: ZipEntry[] = []
  const seenLower = new Set<string>()
  const parentDirsLower = new Set<string>()
  let skillBytes: Uint8Array | undefined
  let envBytes: Uint8Array | undefined

  for (const entry of entries) {
    if (prefix !== "" && !entry.path.startsWith(prefix)) continue

    const relative = prefix === "" ? entry.path : entry.path.slice(prefix.length)
    const isManifest = !relative.includes("/") && relative.toLowerCase() === "skill.md"
    const normalizedPath = isManifest ? "SKILL.md" : relative.toLowerCase() === "env.json" ? "env.json" : relative

    if (!isSafeSkillFilePath(normalizedPath)) return { ok: false, problem: "unsafe" }

    const lower = fold(normalizedPath)

    if (seenLower.has(lower)) return { ok: false, problem: "unsafe" }

    seenLower.add(lower)

    for (const dir of parentDirectories(lower)) parentDirsLower.add(dir)

    if (isManifest) skillBytes = entry.bytes

    if (normalizedPath === "env.json") envBytes = entry.bytes

    files.push({ path: normalizedPath, bytes: entry.bytes, executable: entry.executable })
  }

  // Reject archives where one entry is a file at the same path another entry uses as a directory.
  if (files.some((file) => parentDirsLower.has(fold(file.path)))) return { ok: false, problem: "unsafe" }

  if (!skillBytes) return { ok: false, problem: "no-skill" }

  const skillText = decodeUtf8(skillBytes)

  if (skillText === undefined) return { ok: false, problem: "frontmatter" }

  const frontmatter = parseFrontmatter(skillText)

  if (!frontmatter || !frontmatter.name || !frontmatter.described) return { ok: false, problem: "frontmatter" }

  if (!isValidSkillName(frontmatter.name)) return { ok: false, problem: "name" }

  const envCheck = inspectEnv(envBytes)

  if (!envCheck.ok) return envCheck

  return {
    ok: true,
    id: frontmatter.name,
    name: frontmatter.name,
    files,
    variables: envCheck.variables,
  }
}

// Paths that are one file on macOS or Windows, which ignore case, and macOS also how an accent is composed.
function fold(filePath: string) {
  return filePath.normalize("NFC").toLowerCase()
}

function inspectEnv(
  bytes: Uint8Array | undefined,
):
  | { readonly ok: true; readonly variables: readonly string[] }
  | { readonly ok: false; readonly problem: "env"; readonly line: number } {
  if (!bytes) return { ok: true, variables: [] }

  const text = decodeUtf8(bytes)

  if (text === undefined) return { ok: false, problem: "env", line: 1 }

  const parsed = parseEnv(text)

  if (parsed.line !== undefined) return { ok: false, problem: "env", line: parsed.line }

  return { ok: true, variables: [...parsed.variables.keys()] }
}

/** True when `name` is allowed as a skill folder ID across macOS, Linux and Windows. */
export function isValidSkillName(name: string) {
  if (name.length === 0 || name.length > MAX_NAME_LENGTH) return false

  if (name.startsWith(".")) return false

  if (FORBIDDEN_CHARS.test(name) || hasControlChar(name) || TRAILING_DOT_OR_SPACE.test(name)) return false

  if (WINDOWS_RESERVED.test(name)) return false

  if (FORBIDDEN_SKILL_NAMES.has(name.toLowerCase())) return false

  return true
}

/** True when every segment of a skill-relative path is writable on Windows and does not traverse. */
export function isSafeSkillFilePath(relativePath: string) {
  if (!relativePath) return false

  const segments = relativePath.split("/")

  return segments.every((segment) => {
    if (segment.length === 0 || segment === "." || segment === "..") return false

    if (FORBIDDEN_CHARS.test(segment) || hasControlChar(segment) || TRAILING_DOT_OR_SPACE.test(segment)) return false

    if (WINDOWS_RESERVED.test(segment)) return false

    return true
  })
}

/**
 * Reads what an import needs from the frontmatter at the top of a `SKILL.md`: its `name`, and whether it has a
 * `description`. The server parses the file itself as YAML; a skill it can't read shows as not in use. `undefined` when
 * the file doesn't start with a closed `---` block.
 */
export function parseFrontmatter(text: string): SkillFrontmatter | undefined {
  const block = /^\uFEFF?---[ \t]*\r?\n([\s\S]*?)(?<=\n)---[ \t]*(?:\r?\n|$)/.exec(text)?.[1]

  if (block === undefined) return undefined

  const name = /^name[ \t]*:[ \t]+(.*)$/m.exec(block)?.[1] ?? ""
  const description = /^description[ \t]*:(.*(?:\r?\n(?:[ \t].*)?)*)/m.exec(block)?.[1] ?? ""

  return {
    name: scalar(name),
    // `|` and `>` open a block of indented lines, which may be missing.
    described: description.replace(/^[ \t]*[|>][-+\d]*[ \t]*(?=\r?\n|$)/, "").replaceAll(/["'\s]/g, "").length > 0,
  }
}

// A value on one line, without its quotes or its comment.
function scalar(value: string) {
  const quoted = /^(["'])(.*)\1[ \t]*(?:#.*)?$/.exec(value.trim())

  return quoted ? quoted[2].trim() : value.replace(/(?:^|[ \t])#.*$/, "").trim()
}

function decodeUtf8(bytes: Uint8Array) {
  try {
    return utf8Fatal.decode(bytes)
  } catch {
    return undefined
  }
}

function basename(filePath: string) {
  const slash = filePath.lastIndexOf("/")

  return slash === -1 ? filePath : filePath.slice(slash + 1)
}

function dirname(filePath: string) {
  const slash = filePath.lastIndexOf("/")

  return slash === -1 ? "" : filePath.slice(0, slash)
}

function isStrictAncestor(parent: string, child: string) {
  if (parent === "") return child !== ""

  return child.startsWith(`${parent}/`)
}

function hasControlChar(value: string) {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index)

    if (code < 0x20 || code === 0x7f) return true
  }

  return false
}

function parentDirectories(relativePath: string) {
  const parents: string[] = []
  let slash = relativePath.indexOf("/")

  while (slash !== -1) {
    parents.push(relativePath.slice(0, slash))
    slash = relativePath.indexOf("/", slash + 1)
  }

  return parents
}
