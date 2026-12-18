import { expect, test } from "bun:test"
import { files, text } from "../../../brand/generate-strings"

test("the desktop's shiyou strings match OpenCode's catalogs (run `bun brand/generate-strings.ts`)", async () => {
  const stale = await Promise.all(
    files.map(async ({ locale, file }) => ((await Bun.file(file).text()) === (await text(locale)) ? [] : [locale])),
  )
  expect(stale.flat()).toEqual([])
})
