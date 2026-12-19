// shiyou: pure helpers for a skill's `env.json` file and matching shell commands to the skill they target.
//
// Despite its filename, `env.json` is written by users as `KEY=VALUE` lines (or as a flat JSON object in older
// skills). Shell commands get a skill's variables only when their working directory is inside the skill's folder or
// their command text names that folder or a path inside it.

const ENV_KEY = /^[A-Za-z_][A-Za-z0-9_]*$/
const EXPORT_PREFIX = /^export[ \t]+/

/** Parsed variables from a skill's `env.json`, and the 1-based line number of the first unreadable line, if any. */
export interface ParsedEnv {
  readonly variables: Map<string, string>
  readonly line?: number
}

/** Platform and home folder used to match shell commands against a skill folder. */
export interface MatchContext {
  readonly platform: NodeJS.Platform
  readonly home: string
}

/**
 * Parses a skill's `env.json` text. Accepts `KEY=VALUE` lines (keeping good lines when another line is bad) and, for
 * older skills, a flat JSON object whose values are strings, numbers, booleans or null.
 */
export function parseEnv(text: string): ParsedEnv {
  const clean = text.startsWith("\uFEFF") ? text.slice(1) : text
  const trimmed = clean.trim()

  if (trimmed.startsWith("{")) return parseJsonEnv(trimmed)

  const variables = new Map<string, string>()
  let firstBadLine: number | undefined

  for (const [index, rawLine] of clean.split(/\r?\n/).entries()) {
    const line = rawLine.trim()

    if (line.length === 0 || line.startsWith("#")) continue

    const body = EXPORT_PREFIX.test(line) ? line.replace(EXPORT_PREFIX, "") : line
    const equals = body.indexOf("=")

    if (equals === -1) {
      firstBadLine ??= index + 1
      continue
    }

    const key = body.slice(0, equals).trim()

    if (!ENV_KEY.test(key)) {
      firstBadLine ??= index + 1
      continue
    }

    variables.set(key, stripOuterQuotes(body.slice(equals + 1).trim()))
  }

  if (firstBadLine !== undefined) return { variables, line: firstBadLine }

  return { variables }
}

function parseJsonEnv(text: string): ParsedEnv {
  let parsed: unknown

  try {
    parsed = JSON.parse(text)
  } catch {
    return { variables: new Map(), line: 1 }
  }

  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return { variables: new Map(), line: 1 }

  const variables = new Map<string, string>()

  for (const [key, value] of Object.entries(parsed)) {
    if (!ENV_KEY.test(key)) return { variables: new Map(), line: 1 }

    const formatted = formatJsonValue(value)

    if (formatted === undefined) return { variables: new Map(), line: 1 }

    variables.set(key, formatted)
  }

  return { variables }
}

function formatJsonValue(value: unknown): string | undefined {
  if (value === null) return ""

  if (typeof value === "string") return value

  if (typeof value === "number" || typeof value === "boolean") return String(value)

  return undefined
}

function stripOuterQuotes(value: string) {
  if (value.length < 2) return value

  const first = value[0]
  const last = value[value.length - 1]

  if ((first === '"' && last === '"') || (first === "'" && last === "'")) return value.slice(1, -1)

  return value
}

/**
 * Adds a skill's variables to a shell environment so they override inherited values. On Windows, environment variable
 * names are case-insensitive, so any existing spelling of the same name is removed before setting the new one.
 */
export function applyEnv(
  target: Record<string, string | undefined>,
  variables: ReadonlyMap<string, string>,
  platform: NodeJS.Platform,
) {
  if (platform !== "win32") {
    for (const [key, value] of variables) target[key] = value
    return
  }

  for (const [key, value] of variables) {
    for (const existing of Object.keys(target))
      if (existing.toLowerCase() === key.toLowerCase()) delete target[existing]

    target[key] = value
  }
}

/**
 * Whether a shell command runs in `folder` or names it, or a path inside it, in its text. Commands are compared without
 * their quotes and escapes, so `Application\ Support` and `"Application Support"` are the same. `foo-bar` doesn't name
 * `foo`; a folder called `foo bar` does, since the text no longer says where an argument ends.
 */
export function commandTargetsFolder(
  input: { readonly command: string; readonly cwd: string },
  folder: string,
  context: MatchContext,
): boolean {
  const windows = context.platform === "win32"
  const targets = spellings(spell(folder, windows), spell(context.home, windows), windows)
  const cwd = spell(input.cwd, windows)
  const command = spell(input.command, windows)

  return targets.some((target) => cwd === target || cwd.startsWith(`${target}/`) || names(command, target))
}

// One spelling for paths and command text: no quotes or escapes, and on Windows forward slashes and lower case.
function spell(text: string, windows: boolean) {
  if (!windows) return text.replaceAll(/\\(.)|["']/gs, "$1")

  return text
    .replaceAll("\\ ", " ")
    .replaceAll(/["'`]/g, "")
    .replaceAll(/[\\/]+/g, "/")
    .toLowerCase()
}

// The ways a command can write the folder: in full, as Git Bash's `/c/...`, and from the home folder.
function spellings(folder: string, home: string, windows: boolean) {
  const full = windows ? [folder, folder.replace(/^([a-z]):/, "/$1")] : [folder]

  if (!home || !folder.startsWith(`${home}/`)) return full

  const homes = windows
    ? ["~", "$home", "${home}", "%userprofile%", "$env:userprofile", "${env:userprofile}"]
    : ["~", "$HOME", "${HOME}"]

  return [...full, ...homes.map((item) => item + folder.slice(home.length))]
}

const NAME_CHARACTER = /[\p{L}\p{N}_.-]/u

function names(command: string, target: string) {
  for (let at = command.indexOf(target); at !== -1; at = command.indexOf(target, at + 1)) {
    const next = command[at + target.length]

    if (next === undefined || !NAME_CHARACTER.test(next)) return true
  }

  return false
}
