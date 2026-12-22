import { beforeEach, expect, test } from "bun:test"
import check from "../../desktop/plugins/shiyou/setup_check.js"

// The desktop plugin's check for a missing model (packages/desktop/plugins/shiyou), against a server that answers as
// scripted. Psychoscript's `task` is the plugin runtime's own global.
type Reply = { ok: boolean; status: number; json?: unknown }

const list = (...data: unknown[]): Reply => ({ ok: true, status: 200, json: { data } })
const down: Reply = { ok: false, status: 0 }
const plugin = { id: "shiyou.providers" }
const model = { id: "a", providerID: "gateway" }

let waits = 0

beforeEach(() => {
  waits = 0
  Object.assign(globalThis, { task: { wait: async () => void waits++ } })
})

// Each path's replies in order; the last one repeats.
function server(replies: Record<string, Reply[]>) {
  return {
    RequestAsync: async (_method: string, path: string) => {
      const left = replies[path]
      return left.length > 1 ? left.shift() : left[0]
    },
  }
}

const shown = (...models: unknown[]) => ({ List: () => models })

test("a server with its plugins loaded and no model has none", async () => {
  expect(await check.missing(server({ "/api/plugin": [list(plugin)], "/api/model": [list()] }), shown())).toBe(true)
})

test("a server that is still starting or loading its plugins is waited for", async () => {
  const starting = server({
    "/api/plugin": [down, list(), list(plugin)],
    "/api/model": [list(model)],
  })

  expect(await check.missing(starting, shown())).toBe(false)
  expect(waits).toBe(2)
})

test("one empty list is not enough", async () => {
  const filling = server({ "/api/plugin": [list(plugin)], "/api/model": [list(), list(model)] })

  expect(await check.missing(filling, shown())).toBe(false)
})

test("a model in the window's own list counts, whichever server it is from", async () => {
  const own = server({ "/api/plugin": [list(plugin)], "/api/model": [list()] })

  expect(await check.missing(own, shown({ providerId: "a", modelId: "b" }))).toBe(false)
})

test("models remembered from the app's last run only put the answer off", async () => {
  const remembered = [[{ providerId: "a", modelId: "b" }], []]
  const own = server({ "/api/plugin": [down, list(plugin)], "/api/model": [list()] })

  expect(
    await check.missing(own, { List: () => (remembered.length > 1 ? remembered.shift() : remembered[0]) }),
  ).toBe(true)
  expect(waits).toBe(3)
})

test("a server that never answers says nothing about its models", async () => {
  expect(await check.missing(server({ "/api/plugin": [down], "/api/model": [down] }), shown())).toBe(false)
})
