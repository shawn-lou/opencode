// shiyou: the provider editor's values, and how they become a provider and back. Pure, so `packages/shiyou` tests it.
// The server plugin checks a provider as it saves it (`validate` in packages/shiyou/src/providers/model.ts).

const PROTOCOLS = Object.freeze(["openai-chat", "openai-responses", "anthropic"]);

// The path each API sends a turn to, after the base URL.
const PATHS = Object.freeze({
    "openai-chat": "/chat/completions",
    "openai-responses": "/responses",
    anthropic: "/messages",
});

const LEVELS = Object.freeze(["low", "medium", "high"]);

// The thinking choices of a model row. `custom` takes the level typed beside it.
const CHOICES = Object.freeze(["model", "off", ...LEVELS, "custom"]);

// A model row as it is edited: every field is text. A new model follows the model's own thinking.
function emptyModel(id) {
    return { id: id || "", name: "", thinking: "model", level: "", context: "", output: "" };
}

function modelDraft(model) {
    const level = model.thinking.type === "level" ? model.thinking.level : "";
    const preset = LEVELS.includes(level);
    return {
        id: model.id,
        name: model.name,
        thinking: model.thinking.type !== "level" ? model.thinking.type : preset ? level : "custom",
        level: preset ? "" : level,
        context: model.context == null ? "" : String(model.context),
        output: model.output == null ? "" : String(model.output),
    };
}

// The editor's values for `provider`, or for a new one.
function draftOf(provider) {
    if (provider == null) {
        return { name: "", id: "", protocol: PROTOCOLS[0], baseURL: "", apiKey: "", models: [emptyModel()] };
    }
    return {
        name: provider.name,
        id: provider.id,
        protocol: provider.protocol,
        baseURL: provider.baseURL,
        apiKey: provider.apiKey,
        models: provider.models.map(modelDraft),
    };
}

function thinkingOf(model) {
    if (model.thinking === "model" || model.thinking === "off") {
        return { type: model.thinking };
    }
    return { type: "level", level: model.thinking === "custom" ? model.level : model.thinking };
}

// Empty uses the server's default. Text that is no whole number becomes 0, which the server refuses as a limit.
function tokens(text) {
    const value = text.trim();
    if (value === "") {
        return undefined;
    }
    return /^\d{1,15}$/.test(value) ? Number(value) : 0;
}

function blank(model) {
    return !model.id.trim() && !model.name.trim() && !model.context.trim() && !model.output.trim();
}

// The provider a draft describes, and for each of its models the row it came from: a row left empty is no model.
function providerOf(draft) {
    const rows = [];
    const models = [];
    draft.models.forEach((model, row) => {
        if (blank(model)) {
            return;
        }
        rows.push(row);
        const item = { id: model.id, name: model.name, thinking: thinkingOf(model) };
        const context = tokens(model.context);
        const output = tokens(model.output);
        if (context !== undefined) {
            item.context = context;
        }
        if (output !== undefined) {
            item.output = output;
        }
        models.push(item);
    });
    return {
        rows,
        provider: {
            id: draft.id,
            name: draft.name,
            protocol: draft.protocol,
            baseURL: draft.baseURL,
            apiKey: draft.apiKey,
            models,
        },
    };
}

// A provider ID made from its name: lower case, with runs of other characters turned into one dash.
function slug(name) {
    return name
        .toLowerCase()
        .replace(/[^a-z0-9._-]+/g, "-")
        .replace(/^[-._]+|[-._]+$/g, "")
        .slice(0, 63);
}

function exampleURL(draft) {
    const base = draft.baseURL.trim().replace(/\/+$/, "") || "https://api.example.com/v1";
    return `${base}${PATHS[draft.protocol]}`;
}

module.exports = { PROTOCOLS, CHOICES, emptyModel, draftOf, providerOf, slug, blank, exampleURL };
