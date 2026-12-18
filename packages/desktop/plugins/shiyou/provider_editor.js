// shiyou: the dialog that adds a model provider or changes one: its name and ID, the API's format, address and key,
// and its models with a thinking setting and optional token limits. "Fetch model list" asks the API for IDs to add.

const ui = require("@opencode/ui");
const form = require("./form");
const rpc = require("./rpc");
const drafts = require("./provider_draft");

const DIALOG = "provider";
const RPC = "shiyou.providers";

// The fields of a model row, in the order its columns show them.
const MODEL_FIELDS = Object.freeze(["id", "name", "level", "context", "output"]);

// Column widths of the model table. The ID and name share what is left.
const THINKING = 136;
const TOKENS = 96;
const REMOVE = 28;

// Listed models shown at once; the filter reaches the rest.
const LISTED = 100;

// Which fields each problem of a provider is about.
const NAME_PROBLEMS = Object.freeze(["error.name"]);
const ID_PROBLEMS = Object.freeze(["error.id", "error.id.reserved", "error.id.taken"]);
const URL_PROBLEMS = Object.freeze(["error.baseURL"]);
const MODEL_PROBLEMS = Object.freeze({
    id: ["error.model.id", "error.model.duplicate"],
    name: [],
    level: ["error.model.effort", "error.model.budget"],
    context: ["error.model.limit"],
    output: ["error.model.limit", "error.model.budget"],
});

function create(ctx, on) {
    const I18n = ctx.GetService("I18n");
    const Server = ctx.GetService("Server");
    const Dialog = ctx.GetService("Dialog");
    const changed = ctx.CreateSignal();

    const fields = {
        name: ctx.CreateEditor(),
        id: ctx.CreateEditor(),
        baseURL: ctx.CreateEditor(),
        apiKey: ctx.CreateEditor(),
        filter: ctx.CreateEditor(),
    };
    // Model rows take their text fields from here and give them back, so opening the dialog again makes no new ones.
    const free = [];

    // `closed`, or `editing` / `saving` with what the dialog holds beside its text fields.
    let state = { status: "closed" };
    let attempt = 0;
    let keys = 0;

    function edited() {
        // What was wrong may not be any more; Save checks again.
        if (state.status === "editing") {
            state.problem = null;
        }
        changed.Fire();
    }

    function fill(editor, text) {
        if (editor.Text() !== text) {
            editor.SetText(text);
        }
    }

    function takeRow(model) {
        let editors = free.pop();
        if (editors == null) {
            editors = {};
            for (const name of MODEL_FIELDS) {
                editors[name] = ctx.CreateEditor();
                editors[name].Changed.Connect(edited);
            }
        }
        for (const name of MODEL_FIELDS) {
            fill(editors[name], model[name]);
        }
        return { key: `model-${++keys}`, thinking: model.thinking, editors };
    }

    function draft() {
        return {
            name: fields.name.Text(),
            id: fields.id.Text(),
            protocol: state.protocol,
            baseURL: fields.baseURL.Text(),
            apiKey: fields.apiKey.Text(),
            models: state.rows.map((row) => {
                const model = { thinking: row.thinking };
                for (const name of MODEL_FIELDS) {
                    model[name] = row.editors[name].Text();
                }
                return model;
            }),
        };
    }

    fields.name.Changed.Connect((text) => {
        // A new provider's ID follows its name until the user types one.
        if (state.status === "editing" && state.original == null && !state.idTyped) {
            fill(fields.id, drafts.slug(text));
        }
        edited();
    });
    fields.id.Changed.Connect((text) => {
        if (state.status === "editing" && text !== drafts.slug(fields.name.Text())) {
            state.idTyped = true;
        }
        edited();
    });
    fields.baseURL.Changed.Connect(edited);
    fields.apiKey.Changed.Connect(edited);
    fields.filter.Changed.Connect(() => changed.Fire());

    function reset() {
        attempt++;
        if (state.status !== "closed") {
            free.push(...state.rows.map((row) => row.editors));
        }
        state = { status: "closed" };
        // The key stays in no field once the dialog is gone.
        fill(fields.apiKey, "");
    }

    function open(provider) {
        reset();
        const initial = drafts.draftOf(provider);
        state = {
            status: "editing",
            original: provider,
            protocol: initial.protocol,
            idTyped: provider != null,
            rows: [],
            // `{ key, row? }`: a message and the model row it is about.
            problem: null,
            // `idle`, `busy`, `listed` with the API's `models`, or `failed` with its `message`.
            listing: { status: "idle" },
        };
        fill(fields.name, initial.name);
        fill(fields.id, initial.id);
        fill(fields.baseURL, initial.baseURL);
        fill(fields.apiKey, initial.apiKey);
        fill(fields.filter, "");
        state.idTyped = provider != null;
        state.rows = initial.models.map(takeRow);
        changed.Fire();
        Dialog.Open(DIALOG);
    }

    function close() {
        reset();
        Dialog.Close();
        changed.Fire();
    }

    async function save() {
        if (state.status !== "editing") {
            return;
        }
        const current = ++attempt;
        const { provider, rows } = drafts.providerOf(draft());
        state = { ...state, status: "saving", problem: null };
        changed.Fire();
        const result = await rpc.call(Server, RPC, "save", { provider, replace: state.original != null });
        if (current !== attempt) {
            return;
        }
        if (result.ok && result.output.ok) {
            close();
            on.saved();
            return;
        }
        const problem = result.ok
            ? { key: result.output.problem, row: result.output.model == null ? undefined : rows[result.output.model] }
            : { key: "providers.save.error" };
        state = { ...state, status: "editing", problem };
        changed.Fire();
    }

    async function list() {
        const listing = { status: "busy" };
        state.listing = listing;
        changed.Fire();
        const { protocol, baseURL, apiKey } = draft();
        const result = await rpc.call(Server, RPC, "models", { protocol, baseURL, apiKey });
        // The dialog closed, or asked another API meanwhile.
        if (state.status === "closed" || state.listing !== listing) {
            return;
        }
        if (!result.ok) {
            state.listing = { status: "failed", message: result.message };
        } else if (!result.output.ok) {
            state.listing = { status: "failed", message: result.output.message };
        } else {
            state.listing = { status: "listed", models: result.output.models };
        }
        changed.Fire();
    }

    function addModel(id) {
        const first = state.rows.length === 1 && drafts.blank(draft().models[0]);
        if (id != null && first) {
            // A lone empty row is a placeholder: a listed model takes its place.
            fill(state.rows[0].editors.id, id);
        } else {
            state.rows = [...state.rows, takeRow(drafts.emptyModel(id))];
        }
        edited();
    }

    function removeModel(row) {
        free.push(row.editors);
        state.rows = state.rows.filter((item) => item !== row);
        edited();
    }

    function wrong(keysOf, index) {
        return state.problem != null && keysOf.includes(state.problem.key) && (index == null || state.problem.row === index);
    }

    function message() {
        const problem = state.problem;
        if (problem == null) {
            return null;
        }
        return I18n.T(problem.key, { index: (problem.row == null ? 0 : problem.row) + 1 });
    }

    function field(key, editor, props) {
        return ui.field({ key, editor, w: "full", disabled: state.status === "saving", onSubmit: save, ...props });
    }

    function column(width, node) {
        return width == null ? ui.col({ grow: 1, shrink: true, minW: 0 }, [node]) : ui.col({ w: width, shrink: false }, [node]);
    }

    function heading() {
        const text = (key) => ui.text(I18n.T(key), { ...form.HINT, wrap: false, truncate: true });
        return ui.row({ key: "models-heading", w: "full", gap: 8, align: "center" }, [
            column(null, text("field.model.id")),
            column(null, text("field.model.name")),
            column(THINKING, text("field.model.thinking")),
            column(TOKENS, text("field.model.context")),
            column(TOKENS, text("field.model.output")),
            column(REMOVE, ui.box({ w: REMOVE, h: 1 })),
        ]);
    }

    function modelRow(row, index) {
        const cell = (name, label, placeholder) =>
            field(`${row.key}-${name}`, row.editors[name], {
                label: I18n.T(label),
                placeholder,
                invalid: wrong(MODEL_PROBLEMS[name], index),
                dir: name === "name" ? "auto" : "ltr",
            });
        const thinking = [
            form.line(ui.select({
                key: `${row.key}-thinking`,
                label: I18n.T("field.model.thinking"),
                w: "full",
                value: row.thinking,
                disabled: state.status === "saving",
                options: drafts.CHOICES.map((value) => ({ value, label: I18n.T(`thinking.${value}`) })),
                onChange: (event) => {
                    row.thinking = event.value;
                    edited();
                },
            })),
        ];
        if (row.thinking === "custom") {
            const example = state.protocol === "anthropic" ? "thinking.custom.budget" : "thinking.custom.effort";
            thinking.push(cell("level", "field.model.level", I18n.T(example)));
        }
        const name = row.editors.id.Text().trim() || String(index + 1);
        return ui.row({ key: row.key, w: "full", gap: 8, align: "start" }, [
            column(null, cell("id", "field.model.id", "model-id")),
            column(null, cell("name", "field.model.name", I18n.T("field.model.name.placeholder"))),
            ui.col({ w: THINKING, shrink: false, gap: 4 }, thinking),
            column(TOKENS, cell("context", "field.model.context", I18n.T("field.model.default"))),
            column(TOKENS, cell("output", "field.model.output", I18n.T("field.model.default"))),
            column(
                REMOVE,
                ui.iconButton({
                    key: `${row.key}-remove`,
                    icon: "outline-trash",
                    label: I18n.T("field.model.remove", { name }),
                    disabled: state.status === "saving",
                    onPress: () => removeModel(row),
                })
            ),
        ]);
    }

    // The API's own models that no row has yet, to add with a press.
    function listed() {
        const listing = state.listing;
        if (listing.status === "failed") {
            return [ui.text(I18n.T("model.fetch.error", { message: listing.message }), form.ERROR)];
        }
        if (listing.status !== "listed") {
            return [];
        }
        const present = state.rows.map((row) => row.editors.id.Text().trim());
        const query = fields.filter.Text().trim().toLowerCase();
        const matches = listing.models.filter((id) => !present.includes(id) && id.toLowerCase().includes(query));
        return [
            ui.col({ key: "listed", w: "full", gap: 8, pad: 8, radius: 6, fill: "surface-1" }, [
                ui.row({ w: "full", gap: 8, align: "center" }, [
                    ui.text(I18n.T("model.fetch.count", { count: listing.models.length }), { ...form.HINT, wrap: false, role: "status" }),
                    ui.spacer(),
                    ui.field({
                        key: "listed-filter",
                        editor: fields.filter,
                        w: 240,
                        icon: "magnifying-glass",
                        label: I18n.T("model.fetch.filter"),
                        placeholder: I18n.T("model.fetch.filter"),
                        clearable: query !== "",
                    }),
                ]),
                ui.col(
                    { key: "listed-models", w: "full", maxH: 156, scrollY: true },
                    matches.slice(0, LISTED).map((id) =>
                        ui.row(
                            {
                                key: `listed-${id}`,
                                w: "full",
                                h: 26,
                                px: 8,
                                gap: 8,
                                align: "center",
                                radius: 4,
                                hover: "surface-hover",
                                focusable: true,
                                role: "button",
                                label: I18n.T("model.fetch.add", { name: id }),
                                onPress: () => addModel(id),
                            },
                            [
                                ui.icon("plus", { size: 16, color: "icon-weak" }),
                                ui.text(id, { size: 13, lineHeight: 16, color: "text-chrome", truncate: true, dir: "ltr" }),
                            ]
                        )
                    )
                ),
            ]),
        ];
    }

    function body() {
        const values = draft();
        const adding = state.original == null;
        const saving = state.status === "saving";
        const example = `${values.id.trim() || "my-api"}/${values.models.length > 0 && values.models[0].id.trim() !== "" ? values.models[0].id.trim() : "model"}`;
        return [
            form.pair(
                form.labelled(
                    "name",
                    I18n.T("field.name"),
                    field("provider-name", fields.name, {
                        label: I18n.T("field.name"),
                        placeholder: I18n.T("field.name.placeholder"),
                        invalid: wrong(NAME_PROBLEMS),
                        dir: "auto",
                    })
                ),
                form.labelled(
                    "id",
                    I18n.T("field.id"),
                    field("provider-id", fields.id, {
                        label: I18n.T("field.id"),
                        placeholder: "my-api",
                        disabled: saving || !adding,
                        invalid: wrong(ID_PROBLEMS),
                        dir: "ltr",
                    }),
                    I18n.T("field.id.hint", { example })
                )
            ),
            form.pair(
                form.labelled(
                    "protocol",
                    I18n.T("field.protocol"),
                    form.line(ui.select({
                        key: "provider-protocol",
                        label: I18n.T("field.protocol"),
                        w: "full",
                        value: state.protocol,
                        disabled: saving,
                        options: drafts.PROTOCOLS.map((value) => ({ value, label: I18n.T(`protocol.${value}`) })),
                        onChange: (event) => {
                            state.protocol = event.value;
                            state.listing = { status: "idle" };
                            edited();
                        },
                    }))
                ),
                form.labelled(
                    "key",
                    I18n.T("field.apiKey"),
                    field("provider-key", fields.apiKey, {
                        label: I18n.T("field.apiKey"),
                        placeholder: I18n.T("field.apiKey.placeholder"),
                        secure: true,
                    })
                )
            ),
            form.labelled(
                "url",
                I18n.T("field.baseURL"),
                field("provider-url", fields.baseURL, {
                    label: I18n.T("field.baseURL"),
                    placeholder: "https://api.example.com/v1",
                    invalid: wrong(URL_PROBLEMS),
                    dir: "ltr",
                }),
                I18n.T("field.baseURL.hint", { example: drafts.exampleURL(values) })
            ),
            ui.col({ key: "models", w: "full", gap: 8 }, [
                ui.row({ w: "full", gap: 8, align: "center" }, [
                    ui.text(I18n.T("field.models"), form.LABEL),
                    ui.spacer(),
                    ui.button({
                        key: "models-fetch",
                        text: I18n.T("model.fetch"),
                        icon: "download",
                        variant: "neutral",
                        loading: state.listing.status === "busy",
                        disabled: saving || values.baseURL.trim() === "",
                        onPress: list,
                    }),
                    ui.button({
                        key: "models-add",
                        text: I18n.T("model.add"),
                        icon: "plus",
                        variant: "neutral",
                        disabled: saving,
                        onPress: () => addModel(),
                    }),
                ]),
                ...listed(),
                heading(),
                ...state.rows.map(modelRow),
                ui.text(I18n.T("thinking.hint"), form.HINT),
            ]),
        ];
    }

    ctx.AddDialog({
        id: DIALOG,
        title: I18n.T("providers.title"),
        size: "x-large",
        onDismiss: () => {
            reset();
            changed.Fire();
        },
        render: () => {
            // Read first, so every change draws the dialog again.
            changed.Version();
            if (state.status === "closed") {
                return null;
            }
            const title =
                state.original == null
                    ? I18n.T("providers.dialog.add")
                    : I18n.T("providers.edit", { name: state.original.name });
            return form.dialog(
                "provider-editor",
                title,
                body(),
                message(),
                [
                    ui.button({ key: "provider-cancel", text: I18n.T("cancel"), variant: "neutral", onPress: close }),
                    ui.button({
                        key: "provider-save",
                        text: I18n.T("save"),
                        variant: "contrast",
                        loading: state.status === "saving",
                        onPress: save,
                    }),
                ],
                true
            );
        },
    });

    return { open };
}

module.exports = { create };
