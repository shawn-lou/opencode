import { describe, expect, test } from "bun:test"
import { readFile, stat, writeFile } from "node:fs/promises"
import path from "node:path"
import type { CustomProvider } from "../src/providers/model"
import { install } from "./lib/install"

type Listing = { file: string; providers: CustomProvider[] }

type Context = {
  signal: AbortSignal
  error: (type: string, message: string, data: object) => { type: string; message: string; data: object }
}

type Handlers = {
  list: (input: Record<string, never>, context: Context) => Promise<Listing | { type: string }>
  save: (input: { provider: CustomProvider; replace: boolean }) => Promise<{ ok: boolean; problem?: string }>
  remove: (input: { id: string }) => Promise<Record<string, never>>
  models: (
    input: { protocol: string; baseURL: string; apiKey: string },
    context: Context,
  ) => Promise<{ ok: boolean; models?: string[]; message?: string }>
}

const context: Context = {
  signal: new AbortController().signal,
  error: (type, message, data) => ({ type, message, data }),
}

async function setup() {
  const installed = await install("shiyou-providers.js")
  const registered: Handlers[] = []
  await installed.plugin.setup({
    rpc: { register: async (_definition: { id: string }, handlers: Handlers) => void registered.push(handlers) },
  })
  const rpc = registered[0]

  if (!rpc) throw new Error("the plugin registered no RPC")

  return { ...installed, file: path.join(installed.config, "shiyou-providers.json"), rpc }
}

const gateway: CustomProvider = {
  id: "gateway",
  name: "Gateway",
  protocol: "openai-chat",
  baseURL: "https://llm.example.com/v1",
  apiKey: "sk-test",
  models: [{ id: "m", name: "", thinking: { type: "model" } }],
}

describe("shiyou providers plugin", () => {
  test("saves, replaces and removes providers in a file only the user can read", async () => {
    await using installed = await setup()
    const { file, rpc } = installed

    expect(await rpc.list({}, context)).toEqual({ file, providers: [] })
    expect(await rpc.save({ provider: gateway, replace: false })).toEqual({ ok: true })
    expect(await rpc.save({ provider: gateway, replace: false })).toMatchObject({
      ok: false,
      problem: "error.id.taken",
    })
    expect(await rpc.save({ provider: { ...gateway, name: "Renamed" }, replace: true })).toEqual({ ok: true })
    // Strict: the server refuses undefined fields in an answer.
    expect(await rpc.list({}, context)).toStrictEqual({ file, providers: [{ ...gateway, name: "Renamed" }] })
    if (process.platform !== "win32") expect((await stat(file)).mode & 0o777).toBe(0o600)
    await rpc.remove({ id: "gateway" })
    expect(await rpc.list({}, context)).toEqual({ file, providers: [] })
  })

  test("reports a file it cannot read and leaves it alone", async () => {
    await using installed = await setup()
    const { file, rpc } = installed
    await writeFile(file, "{")

    expect(await rpc.list({}, context)).toMatchObject({ type: "unreadable", data: { file } })
    expect(rpc.save({ provider: gateway, replace: false })).rejects.toThrow()
    expect(await readFile(file, "utf8")).toBe("{")
  })

  test("lists an API's models with its key, or says why it can't", async () => {
    await using installed = await setup()
    const { rpc } = installed

    using server = Bun.serve({
      port: 0,
      fetch: (request) =>
        request.headers.get("authorization") === "Bearer sk-test"
          ? Response.json({ data: [{ id: "b" }, { id: "a" }] })
          : new Response("", { status: 401, statusText: "Unauthorized" }),
    })

    const input = { protocol: "openai-chat", baseURL: `${server.url}v1`, apiKey: "sk-test" }
    expect(await rpc.models(input, context)).toEqual({ ok: true, models: ["a", "b"] })
    expect(await rpc.models({ ...input, apiKey: "" }, context)).toEqual({ ok: false, message: "HTTP 401 Unauthorized" })
  })
})
