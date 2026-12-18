import { copyFile, mkdir, mkdtemp, realpath, rm, symlink } from "node:fs/promises"
import os from "node:os"
import path from "node:path"

/**
 * Puts a bundled plugin where the desktop does, `<server>/config/opencode/plugins`, and loads it there. Every call has
 * its own folder, so its own copy of the module; `using` removes it.
 */
export async function install(name: string) {
  // Resolved, as the plugin finds its folder through its own resolved module URL (macOS links /var to /private/var).
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), "shiyou-plugin-")))
  const config = path.join(root, "server", "config", "opencode")
  const target = path.join(config, "plugins", name)
  await mkdir(path.dirname(target), { recursive: true })
  await copyFile(path.join(import.meta.dir, "../../dist-plugins", name), target)
  // The server gives a plugin its own `effect`; here the bundle finds this package's.
  await mkdir(path.join(root, "node_modules"))
  await symlink(
    path.dirname(Bun.resolveSync("effect/package.json", import.meta.dir)),
    path.join(root, "node_modules", "effect"),
    "junction",
  )

  return {
    root,
    config,
    plugin: (await import(target)).default,
    [Symbol.asyncDispose]: () => rm(root, { recursive: true, force: true }),
  }
}
