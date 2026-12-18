// shiyou: the dialog that adds an MCP server or changes one. The server plugin checks what it is given and writes only
// the fields shown here, so a server's other settings (`timeout`, `oauth`...) and the file's comments stay.

const ui = require("@opencode/ui");
const form = require("./form");
const rpc = require("./rpc");

const DIALOG = "mcp";
const RPC = "shiyou.mcp-config";
const TYPES = Object.freeze(["local", "remote"]);
const FIELDS = Object.freeze(["name", "command", "environment", "url", "headers"]);

function create(ctx, on) {
    const I18n = ctx.GetService("I18n");
    const Server = ctx.GetService("Server");
    const Dialog = ctx.GetService("Dialog");
    const changed = ctx.CreateSignal();
    const fields = {};

    // `closed`, or `editing` / `saving` with what the dialog holds beside its text fields.
    let state = { status: "closed" };
    let attempt = 0;

    for (const name of FIELDS) {
        fields[name] = ctx.CreateEditor();
        fields[name].Changed.Connect(() => {
            if (state.status === "editing") {
                state.errors = { ...state.errors, [name]: undefined };
                state.failure = null;
            }
            changed.Fire();
        });
    }

    function reset() {
        attempt++;
        state = { status: "closed" };
    }

    function open(server) {
        reset();
        for (const name of FIELDS) {
            fields[name].SetText(server == null ? "" : server[name]);
        }
        state = {
            status: "editing",
            original: server == null ? undefined : server.name,
            type: server == null ? TYPES[0] : server.type,
            enabled: server == null || server.enabled,
            // What is wrong per field, as the server names it: a word, or the number of the line.
            errors: {},
            // Why the last save did not happen, as a message.
            failure: null,
        };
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
        const draft = { type: state.type, enabled: state.enabled };
        for (const name of FIELDS) {
            draft[name] = fields[name].Text();
        }
        state = { ...state, status: "saving", errors: {}, failure: null };
        changed.Fire();
        const input = state.original === undefined ? { draft } : { original: state.original, draft };
        const result = await rpc.call(Server, RPC, "save", input);
        if (current !== attempt) {
            return;
        }
        if (result.ok && result.output.ok) {
            close();
            on.saved(result.output.name);
            return;
        }
        state = { ...state, status: "editing" };
        if (!result.ok) {
            state.failure = I18n.T("mcp.failure.request", { error: result.message });
        } else if (result.output.broken) {
            state.failure = I18n.T("mcp.failure.broken", { file: on.file() });
        } else {
            state.errors = result.output.errors || {};
        }
        changed.Fire();
    }

    function error(name) {
        const value = state.errors[name];
        if (value == null) {
            return null;
        }
        return typeof value === "number" ? I18n.T("mcp.error.line", { line: value }) : I18n.T(`mcp.error.${name}.${value}`);
    }

    function text(name, props, hint) {
        const label = I18n.T(`mcp.field.${name}`);
        const wrong = error(name);
        const field = ui.field({
            key: `mcp-${name}`,
            editor: fields[name],
            w: "full",
            dir: "ltr",
            label,
            disabled: state.status === "saving",
            invalid: wrong != null,
            onSubmit: save,
            ...props,
        });
        // A field of several lines is as tall as its text inside: a press below that goes to it too.
        const control = props.multiline
            ? ui.box({ key: `mcp-${name}-box`, w: "full", cursor: "text", onPress: () => fields[name].Focus() }, [field])
            : field;
        return form.labelled(name, label, control, hint, wrong);
    }

    function body() {
        const saving = state.status === "saving";
        const kind =
            state.type === "local"
                ? [
                      text(
                          "command",
                          { mono: true, placeholder: "npx -y @modelcontextprotocol/server-filesystem /path/to/folder" },
                          I18n.T("mcp.field.command.hint")
                      ),
                      text("environment", { mono: true, multiline: true, minH: 64 }, I18n.T("mcp.field.environment.hint")),
                  ]
                : [
                      text("url", { placeholder: "https://example.com/mcp" }),
                      text("headers", { mono: true, multiline: true, minH: 64 }, I18n.T("mcp.field.headers.hint")),
                  ];
        return [
            form.pair(
                text("name", { placeholder: "filesystem" }),
                form.labelled(
                    "type",
                    I18n.T("mcp.field.type"),
                    form.line(ui.select({
                        key: "mcp-type",
                        label: I18n.T("mcp.field.type"),
                        w: "full",
                        value: state.type,
                        disabled: saving,
                        options: TYPES.map((value) => ({ value, label: I18n.T(`mcp.type.${value}`) })),
                        onChange: (event) => {
                            state.type = event.value;
                            changed.Fire();
                        },
                    }))
                )
            ),
            ...kind,
            ui.row({ key: "enabled", w: "full", gap: 16, align: "center" }, [
                ui.text(I18n.T("mcp.field.enabled"), form.LABEL),
                ui.spacer(),
                ui.switch({
                    key: "mcp-enabled",
                    label: I18n.T("mcp.field.enabled"),
                    checked: state.enabled,
                    disabled: saving,
                    onChange: (event) => {
                        state.enabled = event.checked;
                        changed.Fire();
                    },
                }),
            ]),
        ];
    }

    ctx.AddDialog({
        id: DIALOG,
        title: I18n.T("mcp.title"),
        size: "tall",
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
            const title = state.original === undefined ? I18n.T("mcp.dialog.add") : I18n.T("mcp.edit", { name: state.original });
            return form.dialog("mcp-editor", title, body(), state.failure, [
                ui.button({ key: "mcp-cancel", text: I18n.T("cancel"), variant: "neutral", onPress: close }),
                ui.button({
                    key: "mcp-save",
                    text: I18n.T("save"),
                    variant: "contrast",
                    loading: state.status === "saving",
                    onPress: save,
                }),
            ]);
        },
    });

    return { open };
}

module.exports = { create };
