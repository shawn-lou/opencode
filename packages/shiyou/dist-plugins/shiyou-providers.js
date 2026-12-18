// Generated from packages/shiyou/src/providers/plugin.ts by `bun run build` in packages/shiyou. Do not edit.

// src/providers/plugin.ts
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Option as Option2, Schema as Schema2 } from "effect";

// src/json.ts
function json(value) {
  return JSON.parse(JSON.stringify(value));
}

// src/providers/model.ts
import { Option, Schema } from "effect";
var PROTOCOLS = ["openai-chat", "openai-responses", "anthropic"];
var Protocol = Schema.Literals(PROTOCOLS);
var LEVELS = ["low", "medium", "high"];
var isLevel = (value) => LEVELS.some((level) => level === value);
var Thinking = Schema.Union([
  Schema.Struct({ type: Schema.Literal("model") }),
  Schema.Struct({ type: Schema.Literal("off") }),
  Schema.Struct({ type: Schema.Literal("level"), level: Schema.String })
]);
var CustomModel = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  thinking: Thinking,
  context: Schema.optional(Schema.Int),
  output: Schema.optional(Schema.Int)
});
var CustomProvider = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  protocol: Protocol,
  baseURL: Schema.String,
  apiKey: Schema.String,
  models: Schema.Array(CustomModel)
});
var PACKAGES = {
  "openai-chat": "@opencode/ai/providers/openai-compatible",
  "openai-responses": "@opencode/ai/providers/openai-compatible/responses",
  anthropic: "@opencode/ai/providers/anthropic-compatible"
};
var RENAMED = {
  "@opencode/ai/providers/openai-compatible-responses": PACKAGES["openai-responses"]
};
var RESERVED = ["opencode", "opencode-go"];
var PROVIDER_ID = /^[a-z0-9][a-z0-9._-]{0,62}$/;
var PROBLEM_KEYS = [
  "error.name",
  "error.id",
  "error.id.reserved",
  "error.id.taken",
  "error.baseURL",
  "error.models",
  "error.model.id",
  "error.model.duplicate",
  "error.model.limit",
  "error.model.effort",
  "error.model.budget"
];
function normalize(provider) {
  return {
    id: provider.id.trim(),
    name: provider.name.trim(),
    protocol: provider.protocol,
    baseURL: provider.baseURL.trim().replace(/\/+$/, ""),
    apiKey: provider.apiKey.trim(),
    models: provider.models.map((model) => ({
      id: model.id.trim(),
      name: model.name.trim(),
      thinking: model.thinking.type === "level" ? { type: "level", level: model.thinking.level.trim().toLowerCase() } : model.thinking,
      context: model.context,
      output: model.output
    }))
  };
}
function validate(provider, others) {
  if (!provider.name)
    return { key: "error.name" };
  if (!PROVIDER_ID.test(provider.id))
    return { key: "error.id" };
  if (RESERVED.includes(provider.id) || provider.id.startsWith("console-"))
    return { key: "error.id.reserved" };
  if (others.includes(provider.id))
    return { key: "error.id.taken" };
  if (!isHttpURL(provider.baseURL))
    return { key: "error.baseURL" };
  if (provider.models.length === 0)
    return { key: "error.models" };
  const seen = new Set;
  for (const [model, item] of provider.models.entries()) {
    if (!item.id || /[#\s]/.test(item.id))
      return { key: "error.model.id", model };
    if (seen.has(item.id))
      return { key: "error.model.duplicate", model };
    seen.add(item.id);
    if (!positive(item.context) || !positive(item.output))
      return { key: "error.model.limit", model };
    const level = item.thinking.type === "level" ? item.thinking.level : undefined;
    if (level === undefined || isLevel(level))
      continue;
    if (provider.protocol !== "anthropic" && !EFFORT.test(level))
      return { key: "error.model.effort", model };
    if (provider.protocol === "anthropic" && !validBudget(level, item.output))
      return { key: "error.model.budget", model };
  }
  return;
}
var EFFORT = /^[a-z][a-z0-9_-]{0,31}$/;
var validBudget = (level, output = DEFAULT_OUTPUT) => /^\d+$/.test(level) && Number(level) >= 1024 && Number(level) < output;
var positive = (value) => value === undefined || Number.isSafeInteger(value) && value > 0;
function isHttpURL(value) {
  const url = URL.parse(value);
  return url !== null && (url.protocol === "http:" || url.protocol === "https:");
}
var DEFAULT_OUTPUT = 32000;
var BUDGETS = { low: 2048, medium: 8192, high: 24576 };
function budget(level, output = DEFAULT_OUTPUT) {
  return Math.max(1024, Math.min(BUDGETS[level], output - 1));
}
var ModelSettings = Schema.Struct({
  reasoningEffort: Schema.optional(Schema.String),
  reasoningSummary: Schema.optional(Schema.Literal("auto")),
  include: Schema.optional(Schema.Array(Schema.String)),
  thinking: Schema.optional(Schema.Struct({ type: Schema.Literal("enabled"), budgetTokens: Schema.Int }))
});
var ModelConfig = Schema.Struct({
  name: Schema.optional(Schema.String),
  limit: Schema.optional(Schema.Struct({ context: Schema.optional(Schema.Int), output: Schema.optional(Schema.Int) })),
  capabilities: Schema.Struct({
    reasoning: Schema.Union([
      Schema.Struct({ supported: Schema.Literal(false) }),
      Schema.Struct({ supported: Schema.Literal(true), effort: Schema.Array(Schema.String) })
    ])
  }),
  settings: Schema.optional(ModelSettings),
  variants: Schema.optional(Schema.Array(Schema.Struct({ id: Schema.String, settings: ModelSettings })))
});
var ProviderConfig = Schema.Struct({
  name: Schema.String,
  package: Schema.String,
  settings: Schema.Struct({ baseURL: Schema.String, apiKey: Schema.optional(Schema.String) }),
  models: Schema.Record(Schema.String, ModelConfig)
});
var ConfigDocument = Schema.Struct({ providers: Schema.Record(Schema.String, ProviderConfig) });
function levelSettings(protocol, level, output) {
  if (protocol === "openai-chat")
    return { reasoningEffort: level };
  if (protocol === "openai-responses")
    return { reasoningEffort: level, reasoningSummary: "auto", include: ["reasoning.encrypted_content"] };
  return { thinking: { type: "enabled", budgetTokens: isLevel(level) ? budget(level, output) : Number(level) } };
}
var EFFORT_ORDER = ["none", "minimal", "low", "medium", "high", "xhigh", "max"];
var rank = (effort) => {
  const index = EFFORT_ORDER.indexOf(effort);
  return index === -1 ? EFFORT_ORDER.length : index;
};
function efforts(level) {
  if (level === undefined || isLevel(level))
    return [...LEVELS];
  return [...LEVELS, level].toSorted((a, b) => rank(a) - rank(b));
}
function modelConfig(protocol, model) {
  const thinks = model.thinking.type !== "off";
  const level = model.thinking.type === "level" ? model.thinking.level : undefined;
  const limited = model.context !== undefined || model.output !== undefined;
  return {
    name: model.name || undefined,
    limit: limited ? { context: model.context, output: model.output } : undefined,
    capabilities: {
      reasoning: thinks && protocol !== "anthropic" ? { supported: true, effort: efforts(level) } : { supported: false }
    },
    settings: level === undefined ? undefined : levelSettings(protocol, level, model.output),
    variants: thinks && protocol === "anthropic" ? LEVELS.map((item) => ({ id: item, settings: levelSettings(protocol, item, model.output) })) : undefined
  };
}
function toConfig(providers) {
  return {
    providers: Object.fromEntries(providers.map((provider) => [
      provider.id,
      {
        name: provider.name,
        package: PACKAGES[provider.protocol],
        settings: { baseURL: provider.baseURL, apiKey: provider.apiKey || undefined },
        models: Object.fromEntries(provider.models.map((model) => [model.id, modelConfig(provider.protocol, model)]))
      }
    ]))
  };
}
function readThinking(protocol, config) {
  if (protocol !== "anthropic") {
    if (!config.capabilities.reasoning.supported)
      return { type: "off" };
    const effort = config.settings?.reasoningEffort;
    return effort === undefined ? { type: "model" } : { type: "level", level: effort };
  }
  if (!config.variants?.length)
    return { type: "off" };
  const tokens = config.settings?.thinking?.budgetTokens;
  if (tokens === undefined)
    return { type: "model" };
  const preset = LEVELS.find((level) => budget(level, config.limit?.output) === tokens);
  return { type: "level", level: preset ?? String(tokens) };
}
var decodeDocument = Schema.decodeUnknownOption(Schema.fromJsonString(ConfigDocument));
function fromConfig(text) {
  const document = Option.getOrThrowWith(decodeDocument(text), () => new Error("Not a providers file"));
  return Object.entries(document.providers).flatMap(([id, config]) => {
    const name = RENAMED[config.package] ?? config.package;
    const protocol = PROTOCOLS.find((item) => PACKAGES[item] === name);
    if (!protocol)
      return [];
    return [
      {
        id,
        name: config.name,
        protocol,
        baseURL: config.settings.baseURL,
        apiKey: config.settings.apiKey ?? "",
        models: Object.entries(config.models).map(([modelID, model]) => ({
          id: modelID,
          name: model.name ?? "",
          thinking: readThinking(protocol, model),
          context: model.limit?.context,
          output: model.limit?.output
        }))
      }
    ];
  });
}
function upsert(providers, provider) {
  const index = providers.findIndex((item) => item.id === provider.id);
  if (index === -1)
    return [...providers, provider];
  return providers.map((item, position) => position === index ? provider : item);
}
function modelsRequest(input) {
  const url = `${input.baseURL.trim().replace(/\/+$/, "")}/models`;
  const key = input.apiKey.trim();
  const headers = new Map;
  if (input.protocol === "anthropic")
    headers.set("anthropic-version", "2023-06-01");
  if (key && input.protocol === "anthropic")
    headers.set("x-api-key", key);
  if (key && input.protocol !== "anthropic")
    headers.set("authorization", `Bearer ${key}`);
  return { url, headers: Object.fromEntries(headers) };
}
var ModelsReply = Schema.Struct({ data: Schema.Array(Schema.Struct({ id: Schema.String })) });
function modelIDs(reply) {
  return [...new Set(reply.data.map((item) => item.id).filter((id) => id.length > 0))].toSorted((a, b) => a.localeCompare(b));
}

// src/providers/plugin.ts
var LIST_TIMEOUT_MS = 15000;
var schema = Schema2.toStandardSchemaV1;
var ModelListing = Schema2.Union([
  Schema2.Struct({ ok: Schema2.Literal(true), models: Schema2.Array(Schema2.String) }),
  Schema2.Struct({ ok: Schema2.Literal(false), message: Schema2.String })
]);
var SaveResult = Schema2.Union([
  Schema2.Struct({ ok: Schema2.Literal(true) }),
  Schema2.Struct({
    ok: Schema2.Literal(false),
    problem: Schema2.Literals(PROBLEM_KEYS),
    model: Schema2.optional(Schema2.Int)
  })
]);
var ProvidersRpc = {
  id: "shiyou.providers",
  methods: {
    list: {
      input: schema(Schema2.Struct({})),
      output: schema(Schema2.Struct({ file: Schema2.String, providers: Schema2.Array(CustomProvider) })),
      errors: { unreadable: schema(Schema2.Struct({ file: Schema2.String })) }
    },
    save: {
      input: schema(Schema2.Struct({ provider: CustomProvider, replace: Schema2.Boolean })),
      output: schema(SaveResult)
    },
    remove: { input: schema(Schema2.Struct({ id: Schema2.String })), output: schema(Schema2.Struct({})) },
    models: {
      input: schema(Schema2.Struct({ protocol: Protocol, baseURL: Schema2.String, apiKey: Schema2.String })),
      output: schema(ModelListing)
    }
  },
  events: {}
};
var decodeReply = Schema2.decodeUnknownOption(ModelsReply);
var file = path.join(path.dirname(path.dirname(fileURLToPath(import.meta.url))), "shiyou-providers.json");
var queue = { tail: Promise.resolve() };
var plugin = {
  id: "shiyou.providers",
  setup: async (ctx) => {
    await ctx.rpc.register(ProvidersRpc, {
      list: (_, context) => read().then((providers) => ({ file, providers: json(providers) }), () => context.error("unreadable", "The providers file cannot be read", { file })),
      save: (input) => change((providers) => {
        const provider = normalize(input.provider);
        const problem = validate(provider, providers.flatMap((item) => input.replace && item.id === provider.id ? [] : [item.id]));
        if (problem)
          return {
            result: json({ ok: false, problem: problem.key, model: "model" in problem ? problem.model : undefined })
          };
        return { next: upsert(providers, provider), result: { ok: true } };
      }),
      remove: ({ id }) => change((providers) => ({ next: providers.filter((item) => item.id !== id), result: {} })),
      models: async (input, { signal }) => {
        const request = modelsRequest(input);
        try {
          const response = await fetch(request.url, {
            headers: request.headers,
            signal: AbortSignal.any([signal, AbortSignal.timeout(LIST_TIMEOUT_MS)])
          });
          if (!response.ok)
            return { ok: false, message: `HTTP ${response.status} ${response.statusText}`.trim() };
          const reply = decodeReply(await response.json());
          const models = Option2.isSome(reply) ? modelIDs(reply.value) : [];
          if (models.length === 0)
            return { ok: false, message: "The API listed no models." };
          return { ok: true, models };
        } catch (error) {
          return { ok: false, message: error instanceof Error ? error.message : String(error) };
        }
      }
    });
  }
};
var plugin_default = plugin;
function change(update) {
  const run = queue.tail.then(async () => {
    const { next, result } = update(await read());
    if (next)
      await write(next);
    return result;
  });
  queue.tail = run.then(() => {
    return;
  }, () => {
    return;
  });
  return run;
}
async function read() {
  const text = await readFile(file, "utf8").catch((error) => {
    if (error.code === "ENOENT")
      return;
    throw error;
  });
  return text === undefined ? [] : fromConfig(text);
}
async function write(providers) {
  const temporary = `${file}.${process.pid}.tmp`;
  await mkdir(path.dirname(file), { recursive: true });
  try {
    await writeFile(temporary, `${JSON.stringify(toConfig(providers), null, 2)}
`, { mode: 384 });
    await rename(temporary, file);
  } catch (error) {
    await rm(temporary, { force: true });
    throw error;
  }
}
export {
  ProvidersRpc,
  plugin_default as default
};
