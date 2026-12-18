import { expect, test } from "bun:test"
import path from "node:path"
import { bundle, PLUGINS } from "../script/build"

test("the committed bundles match their sources (run `bun run build` in packages/shiyou)", async () => {
  for (const [name, entry] of Object.entries(PLUGINS))
    expect(await bundle(entry)).toBe(await Bun.file(path.join(import.meta.dir, "../dist-plugins", name)).text())
})
