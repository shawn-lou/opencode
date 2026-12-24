// Builds the server plugin of opencode-skill-creator, whose tools its skill calls, from the project's source. Unlike
// the project's own build it needs no npm package at run time, never looks for updates, installs no skill, and starts
// shiyou's own CLI for the evaluations, on shiyou's server.

import { cp, mkdtemp, rm } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { WEB_FONTS } from "./skills-sources"

const root = path.join(import.meta.dir, "..")

const EDITS: Readonly<Record<string, readonly (readonly [string | RegExp, string])[]>> = {
  "skill-creator.ts": [
    // shiyou ships the skill, and updates it with the app.
    [/ {2}\/\/ Auto-install bundled skill files[\s\S]*? {2}void maybeAutoRefreshPluginCache\(\)\n/g, ""],
    [
      'const TEMPLATES_DIR = join(PLUGIN_DIR, "templates")',
      'const TEMPLATES_DIR = join(process.env.SHIYOU_SKILLS || PLUGIN_DIR, "opencode-skill-creator", "templates")',
    ],
    [
      /const GOLD_STANDARDS_PATH = join\([\s\S]*?\n\)/g,
      'const GOLD_STANDARDS_PATH = join(dirname(PLUGIN_DIR), "gold-standards.json")',
    ],
  ],
  // Archived, so the many sessions of an evaluation stay out of the session list.
  "lib/run-eval.ts": [['    "opencode",\n    "run",', '    process.execPath,\n    "run",\n    "--archived",']],
  "lib/improve-description.ts": [['["opencode", "run", ', '[process.execPath, "run", "--archived", ']],
  "lib/report.ts": [[WEB_FONTS, ""]],
  "lib/process.ts": [
    [
      "  return { ...process.env, PWD: cwd }",
      `  // The server runs with the user's own folders in its environment. The CLI needs shiyou's, to find its server.
  const config = dirname(dirname(fileURLToPath(import.meta.url)))
  const server = dirname(dirname(config))
  const user = (names: readonly string[]) =>
    Object.fromEntries(names.map((name) => [name, process.env[name] || null]))
  return {
    ...process.env,
    PWD: cwd,
    SHIYOU_USER_XDG: JSON.stringify(user(["XDG_DATA_HOME", "XDG_CONFIG_HOME", "XDG_CACHE_HOME", "XDG_STATE_HOME"])),
    SHIYOU_USER_CONFIG: JSON.stringify(process.env.OPENCODE_CONFIG || null),
    XDG_DATA_HOME: join(server, "data"),
    XDG_CONFIG_HOME: join(server, "config"),
    XDG_CACHE_HOME: join(server, "cache"),
    XDG_STATE_HOME: join(server, "state"),
    OPENCODE_CONFIG: join(config, "shiyou-providers.json"),
  }`,
    ],
    ['      stdio: ["ignore", "pipe", "pipe"],', '      stdio: ["ignore", "pipe", "pipe"],\n      windowsHide: true,'],
    [
      'import { spawn } from "node:child_process"\n',
      'import { spawn } from "node:child_process"\nimport { dirname, join } from "node:path"\nimport { fileURLToPath } from "node:url"\n',
    ],
  ],
}

// All the plugin takes from `@opencode-ai/plugin`. Named imports leave most of zod out of the bundle.
const TOOL = `import { array, boolean, number, object, string, toJSONSchema } from "zod/v4"
export const tool = Object.assign((definition) => definition, {
  schema: { array, boolean, number, object, string, toJSONSchema },
})`

export async function buildSkillCreator(project: string) {
  const source = await mkdtemp(path.join(os.tmpdir(), "shiyou-skill-creator-"))
  await cp(path.join(project, "plugin"), source, { recursive: true })

  for (const [name, edits] of Object.entries(EDITS)) {
    const file = path.join(source, name)
    const text = await Bun.file(file).text()

    await Bun.write(
      file,
      edits.reduce((current, [find, replace]) => {
        const next = current.replaceAll(find, () => replace)

        if (next === current) throw new Error(`opencode-skill-creator: ${name} no longer has ${find}`)

        return next
      }, text),
    )
  }

  const result = await Bun.build({
    entrypoints: [path.join(source, "runtime-entry.ts")],
    root: source,
    target: "node",
    format: "esm",
    plugins: [
      {
        name: "shiyou",
        setup: (build) => {
          build.onResolve({ filter: /^@opencode-ai\/plugin$/ }, () => ({ path: "tool", namespace: "shiyou" }))
          build.onLoad({ filter: /.*/, namespace: "shiyou" }, () => ({ contents: TOOL, loader: "js" }))
          build.onResolve({ filter: /^zod\/v4$/ }, () => ({ path: Bun.resolveSync("zod/v4", root) }))
          build.onResolve({ filter: /^jsonc-parser$/ }, () => ({
            path: Bun.resolveSync("jsonc-parser/lib/esm/main.js", root),
          }))
        },
      },
    ],
    banner: `// The plugin of https://github.com/antongulin/opencode-skill-creator (Apache License 2.0), built and changed for shiyou
// by \`bun run skills\` in packages/shiyou (script/skill-creator.ts). It includes zod and jsonc-parser (MIT License).
// The licenses are in skills/opencode-skill-creator. Do not edit.`,
  })

  await Bun.write(path.join(root, "dist-plugins/shiyou-skill-creator.js"), await result.outputs[0].text())
  await rm(source, { recursive: true, force: true })
}
