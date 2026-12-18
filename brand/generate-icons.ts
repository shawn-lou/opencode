#!/usr/bin/env bun
/**
 * Regenerates shiyou's app icons from brand/shiyou.svg, in place of OpenCode's in packages/desktop/apps/desktop/assets:
 * `icon-prod` (the release), `icon-dev` (dev and local builds), and `icon` with the root `icon.icns` and `icon.ico`
 * (beta). Every PNG keeps its name and size.
 *
 *   bun brand/generate-icons.ts
 *
 * The mark (the left part of the artwork, without 识油) is drawn by Chrome at each size, on a light tile tinted per
 * channel. Set CHROMIUM_PATH to another Chromium executable.
 */
import { $, Glob } from "bun"
import { mkdtemp, rm } from "node:fs/promises"
import os from "node:os"
import path from "node:path"

const root = path.resolve(import.meta.dir, "..")
const assets = path.join(root, "packages/desktop/apps/desktop/assets")
const chromium = process.env.CHROMIUM_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"

// The mark's group in the artwork, and its box in that group's coordinates.
const artwork = await Bun.file(path.join(import.meta.dir, "shiyou.svg")).text()
const defs = artwork.match(/<defs>[\s\S]*?<\/defs>/)?.[0] ?? ""
const mark = artwork.match(/<g id="编组-3">[\s\S]*?<\/g>/)?.[0]
if (!mark) throw new Error("brand/shiyou.svg has no mark group (id 编组-3)")
const box = { width: 109.36, height: 96.78 }

// A light tile per channel, so an installed beta or dev build is told apart from the release at a glance.
const tiles = {
  prod: ["#ffffff", "#eef1f5"],
  beta: ["#fff8e8", "#fde7b8"],
  dev: ["#eef5fd", "#d3e4f7"],
} as const

type Channel = keyof typeof tiles
type Tile = "rounded" | "square" | "macos"

/** The icon as SVG on a 1024 canvas. `macos` is the pre-macOS 26 grid: an 824 squircle with a shadow. */
function icon(channel: Channel, shape: Tile) {
  const [top, bottom] = tiles[channel]
  const tile = shape === "macos" ? { x: 100, size: 824 } : { x: 0, size: 1024 }
  const radius = shape === "square" ? 0 : tile.size * 0.225
  const scale = (tile.size * 0.62) / box.width
  const x = tile.x + (tile.size - box.width * scale) / 2
  const y = tile.x + (tile.size - box.height * scale) / 2

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024">
  ${defs}
  <defs>
    <linearGradient id="tile" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${top}"/><stop offset="1" stop-color="${bottom}"/></linearGradient>
    <filter id="shadow" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="10" stdDeviation="12" flood-color="#000" flood-opacity="0.28"/></filter>
  </defs>
  <rect x="${tile.x}" y="${tile.x}" width="${tile.size}" height="${tile.size}" rx="${radius}" fill="url(#tile)"${shape === "macos" ? ' filter="url(#shadow)"' : ""}/>
  ${shape === "square" ? "" : `<rect x="${tile.x + 1}" y="${tile.x + 1}" width="${tile.size - 2}" height="${tile.size - 2}" rx="${radius - 1}" fill="none" stroke="#000" stroke-opacity="0.08" stroke-width="2"/>`}
  <g transform="translate(${x} ${y}) scale(${scale})">${mark}</g>
</svg>`
}

const work = await mkdtemp(path.join(os.tmpdir(), "shiyou-icons-"))

/** The 1024-point drawing as a PNG `size` pixels wide. */
async function render(svg: string, size: number) {
  const page = path.join(work, "icon.html")
  const shot = path.join(work, "icon.png")
  await Bun.write(
    page,
    `<html><body style="margin:0;background:transparent">${svg.replace('width="1024" height="1024"', `width="${size}" height="${size}"`)}</body></html>`,
  )
  await $`${chromium} --headless --disable-gpu --hide-scrollbars --no-first-run --user-data-dir=${path.join(work, "profile")} --default-background-color=00000000 --window-size=${size},${size} --force-device-scale-factor=1 --screenshot=${shot} file://${page}`.quiet()
  const png = Buffer.from(await Bun.file(shot).arrayBuffer())

  if (pngSize(png) !== size) throw new Error(`Chrome drew ${pngSize(png)} pixels instead of ${size}`)

  return png
}

const pngSize = (png: Buffer) => png.readUInt32BE(16)

/** An ICNS file of PNG entries, which macOS reads since 10.7. */
function icns(entries: [type: string, png: Buffer][]) {
  const chunks = entries.map(([type, png]) => {
    const head = Buffer.alloc(8)
    head.write(type, 0, "latin1")
    head.writeUInt32BE(png.length + 8, 4)
    return Buffer.concat([head, png])
  })
  const head = Buffer.alloc(8)
  head.write("icns", 0, "latin1")
  head.writeUInt32BE(8 + chunks.reduce((sum, chunk) => sum + chunk.length, 0), 4)
  return Buffer.concat([head, ...chunks])
}

/** An ICO file of PNG entries. */
function ico(pngs: Buffer[]) {
  const head = Buffer.alloc(6 + pngs.length * 16)
  head.writeUInt16LE(1, 2)
  head.writeUInt16LE(pngs.length, 4)
  let offset = head.length
  pngs.forEach((png, index) => {
    const size = pngSize(png)
    const at = 6 + index * 16
    head.writeUInt8(size >= 256 ? 0 : size, at)
    head.writeUInt8(size >= 256 ? 0 : size, at + 1)
    head.writeUInt16LE(1, at + 4)
    head.writeUInt16LE(32, at + 6)
    head.writeUInt32LE(png.length, at + 8)
    head.writeUInt32LE(offset, at + 12)
    offset += png.length
  })
  return Buffer.concat([head, ...pngs])
}

// Where each channel's icons live: the folder of its PNGs, and the one of its icon.icns and icon.ico.
const folders: Record<Channel, { pngs: string; bundles: string }> = {
  prod: { pngs: "icon-prod", bundles: "icon-prod" },
  dev: { pngs: "icon-dev", bundles: "icon-dev" },
  beta: { pngs: "icon", bundles: "." },
}

for (const channel of Object.keys(tiles) as Channel[]) {
  const pngs = path.join(assets, folders[channel].pngs)
  const bundles = path.join(assets, folders[channel].bundles)
  const rounded = icon(channel, "rounded")
  const macos = icon(channel, "macos")
  const drawn = new Map<string, Buffer>()

  const draw = async (svg: string, size: number) => {
    const key = `${svg === macos}:${size}`
    const png = drawn.get(key) ?? (await render(svg, size))
    drawn.set(key, png)

    return png
  }

  for (const name of ["*.png", "linux/*.png"].flatMap((pattern) => [...new Glob(pattern).scanSync(pngs)])) {
    const file = path.join(pngs, name)
    const size = pngSize(Buffer.from(await Bun.file(file).arrayBuffer()))
    await Bun.write(file, await draw(rounded, size))
  }

  await Bun.write(
    path.join(bundles, "icon.icns"),
    icns([
      ["icp4", await draw(macos, 16)],
      ["icp5", await draw(macos, 32)],
      ["ic11", await draw(macos, 32)],
      ["ic12", await draw(macos, 64)],
      ["ic07", await draw(macos, 128)],
      ["ic13", await draw(macos, 256)],
      ["ic08", await draw(macos, 256)],
      ["ic14", await draw(macos, 512)],
      ["ic09", await draw(macos, 512)],
      ["ic10", await draw(macos, 1024)],
    ]),
  )

  const win: Buffer[] = []
  for (const size of [32, 16, 24, 48, 64, 256]) win.push(await draw(rounded, size))
  await Bun.write(path.join(bundles, "icon.ico"), ico(win))

  // macOS 26 masks the Icon Composer artwork itself, so it is a full square.
  const composer = path.join(pngs, "icon.icon/Assets/icon.png")
  if (await Bun.file(composer).exists()) await Bun.write(composer, await render(icon(channel, "square"), 1024))

  console.log(`Generated ${channel} icons`)
}

await rm(work, { recursive: true, force: true })
