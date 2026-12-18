// shiyou: a plugin for shiyou's bundled server that keeps the providers the user adds under Settings › Model providers
// (the `shiyou-providers` desktop plugin). It registers the `shiyou.providers` RPC, which lists, saves and removes them
// in `shiyou-providers.json` and asks an API for its models. The desktop starts the server with OPENCODE_CONFIG pointing
// at that file, so the server loads and watches it like any other config. The file is the only store, so API keys sit
// there in plain text, readable only by the user (mode 0600).
//
// `bun run build` bundles this file; the desktop copies the bundle into the server's plugins folder each time it
// starts the server, so edits made there are replaced.

import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { Option, Schema } from "effect"
import type { Plugin } from "@opencode/plugin"
import { json } from "../json"
import {
  CustomProvider,
  fromConfig,
  modelIDs,
  ModelsReply,
  modelsRequest,
  normalize,
  PROBLEM_KEYS,
  Protocol,
  toConfig,
  upsert,
  validate,
} from "./model"

const LIST_TIMEOUT_MS = 15_000

const schema = Schema.toStandardSchemaV1

/** A `/models` listing: the IDs, or why the API did not answer with them. */
const ModelListing = Schema.Union([
  Schema.Struct({ ok: Schema.Literal(true), models: Schema.Array(Schema.String) }),
  Schema.Struct({ ok: Schema.Literal(false), message: Schema.String }),
])

/** A save: done, or the problem found against the file as it now is. */
const SaveResult = Schema.Union([
  Schema.Struct({ ok: Schema.Literal(true) }),
  Schema.Struct({
    ok: Schema.Literal(false),
    problem: Schema.Literals(PROBLEM_KEYS),
    /** The model the problem is about, counted from 0. */
    model: Schema.optional(Schema.Int),
  }),
])

export const ProvidersRpc = {
  id: "shiyou.providers",
  methods: {
    /** The saved providers, in the order they were added. Fails when the file cannot be read. */
    list: {
      input: schema(Schema.Struct({})),
      output: schema(Schema.Struct({ file: Schema.String, providers: Schema.Array(CustomProvider) })),
      errors: { unreadable: schema(Schema.Struct({ file: Schema.String })) },
    },
    /** Adds a provider, or with `replace` changes the saved one with its ID. */
    save: {
      input: schema(Schema.Struct({ provider: CustomProvider, replace: Schema.Boolean })),
      output: schema(SaveResult),
    },
    /** Removes the provider with this ID. */
    remove: { input: schema(Schema.Struct({ id: Schema.String })), output: schema(Schema.Struct({})) },
    /** Asks the API for its models. */
    models: {
      input: schema(Schema.Struct({ protocol: Protocol, baseURL: Schema.String, apiKey: Schema.String })),
      output: schema(ModelListing),
    },
  },
  events: {},
} as const

const decodeReply = Schema.decodeUnknownOption(ModelsReply)

// Beside the server's global config, in whose `plugins` folder the desktop installs this file. The desktop names the
// same file in OPENCODE_CONFIG (packages/desktop/apps/desktop/src/workspace/servers/sidecar/shiyou.rs).
const file = path.join(path.dirname(path.dirname(fileURLToPath(import.meta.url))), "shiyou-providers.json")

// Changes run one at a time, each on the list the one before left. Every project of the server shares this module.
const queue = { tail: Promise.resolve() }

const plugin: Plugin.Plugin = {
  id: "shiyou.providers",
  setup: async (ctx) => {
    await ctx.rpc.register(ProvidersRpc, {
      list: (_, context) =>
        read().then(
          (providers) => ({ file, providers: json(providers) }),
          () => context.error("unreadable", "The providers file cannot be read", { file }),
        ),
      save: (input) =>
        change((providers): Change<typeof SaveResult.Type> => {
          const provider = normalize(input.provider)

          const problem = validate(
            provider,
            providers.flatMap((item) => (input.replace && item.id === provider.id ? [] : [item.id])),
          )

          if (problem)
            return {
              result: json({ ok: false, problem: problem.key, model: "model" in problem ? problem.model : undefined }),
            }

          return { next: upsert(providers, provider), result: { ok: true } }
        }),
      remove: ({ id }) => change((providers) => ({ next: providers.filter((item) => item.id !== id), result: {} })),
      models: async (input, { signal }) => {
        const request = modelsRequest(input)

        try {
          const response = await fetch(request.url, {
            headers: request.headers,
            signal: AbortSignal.any([signal, AbortSignal.timeout(LIST_TIMEOUT_MS)]),
          })

          if (!response.ok)
            return { ok: false, message: `HTTP ${response.status} ${response.statusText}`.trim() } as const

          const reply = decodeReply(await response.json())
          const models = Option.isSome(reply) ? modelIDs(reply.value) : []

          if (models.length === 0) return { ok: false, message: "The API listed no models." } as const

          return { ok: true, models } as const
        } catch (error) {
          return { ok: false, message: error instanceof Error ? error.message : String(error) } as const
        }
      },
    })
  },
}

export default plugin

/** What one change of the saved list does: the list to write, if any, and what the caller gets back. */
type Change<A> = { readonly next?: readonly CustomProvider[]; readonly result: A }

function change<A>(update: (providers: CustomProvider[]) => Change<A>) {
  const run = queue.tail.then(async () => {
    const { next, result } = update(await read())

    if (next) await write(next)

    return result
  })

  queue.tail = run.then(
    () => undefined,
    () => undefined,
  )

  return run
}

async function read(): Promise<CustomProvider[]> {
  const text = await readFile(file, "utf8").catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return undefined
    throw error
  })

  return text === undefined ? [] : fromConfig(text)
}

// The server watches the folder, so the new file replaces the old in one rename and is never read half written.
// It holds API keys, so only this user may read it.
async function write(providers: readonly CustomProvider[]) {
  const temporary = `${file}.${process.pid}.tmp`

  await mkdir(path.dirname(file), { recursive: true })

  try {
    await writeFile(temporary, `${JSON.stringify(toConfig(providers), null, 2)}\n`, { mode: 0o600 })
    await rename(temporary, file)
  } catch (error) {
    await rm(temporary, { force: true })

    throw error
  }
}
