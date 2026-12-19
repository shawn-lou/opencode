#!/usr/bin/env bun
// Bundles shiyou's server plugins into `dist-plugins`, which the desktop app embeds (packages/desktop/apps/desktop/src/
// workspace/servers/sidecar/shiyou.rs) and copies into its server's plugins folder. The bundles are committed, so a
// desktop build needs no JavaScript step; `test/build.test.ts` fails when they are out of date. `effect` stays an
// import: the server gives plugins its own copy.

import path from "node:path"

const root = path.join(import.meta.dir, "..")

export const PLUGINS = {
  "shiyou-hide-opencode.js": "src/hide-opencode/plugin.ts",
  "shiyou-mcp-config.js": "src/mcp/plugin.ts",
  "shiyou-providers.js": "src/providers/plugin.ts",
  "shiyou-skills.js": "src/skills/plugin.ts",
} as const

export async function bundle(entry: string) {
  const result = await Bun.build({
    entrypoints: [path.join(root, entry)],
    root,
    target: "node",
    format: "esm",
    external: ["effect"],
    plugins: [
      {
        name: "jsonc-parser-esm",
        // Its `main` is a UMD build, whose inner requires a bundle leaves behind.
        setup: (build) => {
          build.onResolve({ filter: /^jsonc-parser$/ }, () => ({
            path: Bun.resolveSync("jsonc-parser/lib/esm/main.js", root),
          }))
        },
      },
    ],
    banner: `// Generated from packages/shiyou/${entry} by \`bun run build\` in packages/shiyou. Do not edit.`,
  })

  return result.outputs[0]!.text()
}

if (import.meta.main)
  for (const [name, entry] of Object.entries(PLUGINS))
    await Bun.write(path.join(root, "dist-plugins", name), await bundle(entry))
