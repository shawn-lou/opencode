// shiyou: the skills that ship with the app (`packages/shiyou/skills`). They are used where they are installed, and the
// desktop names that folder in SHIYOU_SKILLS when it starts the server. A server without it has no bundled skills.

import { readFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { Schema } from "effect"
import type { Plugin } from "@opencode/plugin"
import { commandTargetsFolder } from "./env"

const decodeIndex = Schema.decodeUnknownPromise(
  Schema.fromJsonString(
    Schema.Array(
      Schema.Struct({
        id: Schema.String.pipe(Schema.brand("Skill.ID")),
        name: Schema.String.pipe(Schema.brand("Skill.Name")),
        description: Schema.String,
        autoinvoke: Schema.optionalKey(Schema.Boolean),
      }),
    ),
  ),
)
const absolute = Schema.decodeUnknownSync(Schema.String.pipe(Schema.brand("AbsolutePath")))

// Where a skill says it can be installed for every project. shiyou's own folder is another one.
const GLOBAL_SKILLS = "~/.config/opencode/skills"

// Set for commands unless the user has their own value, everywhere or only for those that name a folder of these skills.
const VARIABLES = [
  // What the skills' tools would send or fetch by themselves: usage reports, update checks and a logo.
  { name: "ARCHIFY_UPDATE_CHECK_DISABLED" },
  { name: "IMPECCABLE_NO_UPDATE_CHECK" },
  { name: "MINERU_TELEMETRY_DISABLED" },
  { name: "SUPERPOWERS_DISABLE_TELEMETRY" },
  { name: "DO_NOT_TRACK", folder: "impeccable" },
  // Python would write its cache into the installed app.
  { name: "PYTHONDONTWRITEBYTECODE", folder: "." },
]

/** Adds the bundled skills to the server. `userSkills` is the folder of the user's own. */
export async function addBundledSkills(ctx: Plugin.Context, userSkills: string) {
  const root = process.env.SHIYOU_SKILLS

  if (!root) return

  const skills = await readBundledSkills(root, userSkills)
  const context = { platform: process.platform, home: os.homedir() }

  await ctx.skill.transform((editor) => {
    // A skill the user has under the same ID stays theirs.
    for (const skill of skills) if (!editor.get(skill.id)) editor.add(skill)
  })
  await ctx.shell.hook("create.before", (event) => {
    for (const { name, folder } of VARIABLES)
      if (!folder || commandTargetsFolder(event, path.join(root, folder), context)) event.env[name] ??= "1"
  })
}

async function readBundledSkills(folder: string, userSkills: string) {
  const index = await decodeIndex(await readFile(path.join(folder, "index.json"), "utf8"))

  return Promise.all(
    index.map(async (skill) => {
      const file = path.join(folder, skill.id, "SKILL.md")
      const text = await readFile(file, "utf8")

      return {
        ...skill,
        path: absolute(file),
        content: text.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, "").replaceAll(GLOBAL_SKILLS, () => userSkills),
      }
    }),
  )
}
