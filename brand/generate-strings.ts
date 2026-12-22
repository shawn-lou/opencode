#!/usr/bin/env bun
// shiyou: writes the app's strings that name it, with shiyou's name, into the `shiyou` layer of the desktop's
// catalogs (packages/desktop/crates/opencode-i18n/locales/shiyou), which lies over OpenCode's own layers. Built-in
// plugins take theirs from the same files (packages/desktop/apps/desktop/build.rs). OpenCode's catalogs stay as they
// are, so an upstream sync never conflicts here: run `bun brand/generate-strings.ts` after one, and look through the
// strings it lists, which name OpenCode and are not in KEYS.

import path from "node:path"
import { Glob } from "bun"

const NAME = "shiyou"

/** The languages that call the app by its Chinese name, as `name()` in `crates/opencode-ui/src/shiyou.rs` has it. */
const CHINESE = new Set(["zh", "zht"])

/** Strings that quote the name as macOS shows it, which is the app bundle's in every language. */
const QUOTED = new Set(["plugin.browser.signins.keychain"])

const root = path.join(import.meta.dir, "..")
const locales = path.join(root, "packages/desktop/crates/opencode-i18n/locales")
const plugins = path.join(root, "packages/desktop/plugins")

/**
 * Strings whose "OpenCode" means this desktop app, in every language. Strings about the OpenCode server and CLI
 * (`opencode pair`, "Update OpenCode on this server"), the OpenCode Go, Console and Zen services, and the trademark keep
 * the name, because there it names someone else's software or service. `*` stands for the rest of a key.
 */
const KEYS = [
  "deepLink.open.description",
  "desktop.backgroundNotice.message",
  "desktop.*Usage",
  "desktop.menu.app",
  "desktop.menu.ariaLabel",
  "desktop.recovery.*",
  "dialog.mcp.signIn.description",
  "dialog.provider.description",
  "error.chain.mcpFailed",
  "project.settings.*",
  "provider.connect.apiKey.description",
  "provider.connect.chatgpt*",
  "provider.connect.oauth.paste.description",
  "settings.about.notices.description",
  "settings.general.row.*",
  "settings.secrets.*",
  "settings.workspaces.empty.description",
  "tips.browse.description",
  "ui.secret.card.tooltip",
  "voice.assistant",
  "rune.browser.*",
  "rune.crash.*",
  "rune.files.root.refused",
  "rune.link.menu.openInBrowser",
  "rune.office.*",
  "rune.plugins.refused.remoteUnsupported",
  "rune.renderer.description",
  "rune.settings.*",
  "rune.sidecar.competing",
  "rune.sidecar.retrying",
  "rune.storage.*",
  "plugin.browser.*",
  "plugin.details.mcp.signIn.description",
  "plugin.details.setup.*",
  "plugin.pairing.screenActive.description",
  "plugin.wsl.onboarding.wslNotInstalled.description",
  "plugin.wsl.onboarding.wslUnavailable.description",
  "plugin.wsl.onboarding.windowsRestartRequired",
]

// Keys a pattern above takes in that keep the name.
const KEEP = new Set(["plugin.browser.site.local.description"])

/** Strings that advertise OpenCode's own services, which shiyou turns off, left empty. */
const EMPTIED = new Set(["command.provider.connect.description"])

type Catalog = Record<string, string>

const read = async (file: string): Promise<Catalog> =>
  (await Bun.file(file).exists()) ? await Bun.file(file).json() : {}

const patterns = KEYS.map((key) => new RegExp(`^${key.replace(/[.]/g, "\\.").replace("*", ".*")}$`))

const ours = (key: string) => !KEEP.has(key) && patterns.some((pattern) => pattern.test(key))

const manifest: { layers: string[]; locales: { id: string }[] } = await Bun.file(
  path.join(locales, "locales.json"),
).json()

const builtin = [...new Glob("*/plugin.toml").scanSync(plugins)].map((file) => path.dirname(file)).sort()

/** Every string in one language, as the app and its built-in plugins read them without shiyou's layer. */
async function merged(locale: string) {
  const layers = manifest.layers.filter((layer) => layer !== "shiyou")
  const all: Catalog = {}

  for (const layer of layers) Object.assign(all, await read(path.join(locales, layer, `${locale}.json`)))

  for (const id of builtin.filter((id) => id !== "shiyou"))
    for (const folder of ["locales/fill", "locales"]) {
      const catalog = await read(path.join(plugins, id, folder, `${locale}.json`))

      for (const [key, value] of Object.entries(catalog)) all[`plugin.${id}.${key}`] = value
    }

  return all
}

/** `value` with shiyou's name for OpenCode's. Chinese sets no space between the name and the characters around it. */
function rename(locale: string, key: string, value: string) {
  if (!CHINESE.has(locale)) return value.replaceAll("OpenCode", NAME)

  const quoted = QUOTED.has(key) ? value.replace(/(?<=[“「])OpenCode(?=[”」])/, NAME) : value

  return quoted
    .replaceAll("OpenCode", "识油")
    .replace(/(?<=\p{Script=Han}) (?=识油)|(?<=识油) (?=\p{Script=Han})/gu, "")
}

/** shiyou's layer for one language: only the strings it changes. */
export async function layer(locale: string) {
  const entries = Object.entries(await merged(locale)).flatMap(([key, value]): [string, string][] => {
    if (EMPTIED.has(key)) return [[key, ""]]

    return ours(key) && value.includes("OpenCode") ? [[key, rename(locale, key, value)]] : []
  })

  return Object.fromEntries(entries.sort(([a], [b]) => (a < b ? -1 : 1)))
}

export const files = manifest.locales.map((locale) => ({
  locale: locale.id,
  file: path.join(locales, "shiyou", `${locale.id}.json`),
}))

export const text = async (locale: string) => `${JSON.stringify(await layer(locale), null, 2)}\n`

if (import.meta.main) {
  for (const { locale, file } of files) await Bun.write(file, await text(locale))

  const rest = Object.entries(await merged("en")).filter(([key, value]) => value.includes("OpenCode") && !ours(key))
  console.log(`Wrote ${files.length} languages. Strings that still say OpenCode:`)
  for (const [key, value] of rest) console.log(`  ${key}: ${value.split("\n")[0]}`)
}
