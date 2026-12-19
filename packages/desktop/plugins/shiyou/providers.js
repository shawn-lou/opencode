// shiyou: the user's own providers on OpenCode's Settings > Providers: Add provider in its header, and Edit and Remove
// on the rows of the providers added there, which open `provider_editor.js`. The server plugin `shiyou.providers` keeps
// them.

const ui = require("@opencode/ui");
const rpc = require("./rpc");
const row = require("./row");
const editor = require("./provider_editor");

const PAGE = "providers";
const RPC = "shiyou.providers";

function add(ctx) {
    const I18n = ctx.GetService("I18n");
    const Server = ctx.GetService("Server");
    const Dialog = ctx.GetService("Dialog");
    const Toast = ctx.GetService("Toast");
    const Layout = ctx.GetService("Layout");
    const changed = ctx.CreateSignal();

    // `idle` until the page first shows, then `loading`, `ready` with the saved providers and the IDs of those the
    // server runs, or `failed` with the message.
    let page = { status: "idle" };
    let request = 0;

    async function load() {
        const current = ++request;
        if (page.status !== "ready") {
            page = { status: "loading" };
            changed.Fire();
        }
        const result = await rpc.call(Server, RPC, "list", {});
        const running = result.ok ? await rpc.data(Server, "/api/provider") : null;
        // A newer read answers for this one.
        if (current !== request) {
            return;
        }
        if (result.ok) {
            page = {
                status: "ready",
                providers: result.output.providers,
                running: running == null ? null : running.map((provider) => provider.id),
            };
        } else {
            page = {
                status: "failed",
                message: I18n.T(result.type === "unreadable" ? "providers.load.error" : "providers.unavailable"),
            };
        }
        changed.Fire();
    }

    function refresh() {
        if (page.status === "ready" || page.status === "failed") {
            task.spawn(load);
        }
    }

    // Every render comes through here, so each draws again after a change, and the first one starts the read.
    function current() {
        changed.Version();
        if (page.status === "idle") {
            page = { status: "loading" };
            task.spawn(load);
        }
        return page;
    }

    // The server reads the file again when it changes, whoever changed it: another window, say.
    Server.OnEvent("config.updated", { server: "local" }).Connect(refresh);
    Server.OnEvent("provider.updated", { server: "local" }).Connect(refresh);

    const form = editor.create(ctx, {
        saved: () => {
            Toast.Success(I18n.T("providers.saved"));
            task.spawn(load);
        },
    });

    async function remove(provider) {
        const confirmed = await Dialog.ConfirmAsync({
            title: I18n.T("providers.remove", { name: provider.name }),
            body: I18n.T("providers.remove.confirm", { name: provider.name }),
            confirmLabel: I18n.T("remove"),
            cancelLabel: I18n.T("cancel"),
            destructive: true,
        });
        if (!confirmed) {
            return;
        }
        const result = await rpc.call(Server, RPC, "remove", { id: provider.id });
        if (!result.ok) {
            Toast.Error(I18n.T("providers.save.error"), result.message);
        }
        await load();
    }

    function open(provider) {
        form.open(provider, page.status === "ready" ? page.providers.map((item) => item.id) : []);
    }

    function controls(provider) {
        return row.controls(I18n, `provider-${provider.id}`, {
            detail: I18n.T("providers.models", { count: provider.models.length }),
            help: `${I18n.T(`protocol.${provider.protocol}`)} · ${provider.baseURL}`,
            names: { edit: I18n.T("providers.edit", { name: provider.name }), remove: I18n.T("providers.remove", { name: provider.name }) },
            onEdit: () => open(provider),
            onRemove: () => remove(provider),
        });
    }

    ctx.AddSettingsPage({
        id: PAGE,
        page: "providers",
        title: I18n.T("providers.title"),
        entries: [
            {
                id: "shiyou-providers",
                title: I18n.T("providers.add"),
                description: I18n.T("providers.description"),
                keywords: "provider api key model base url endpoint openai anthropic thinking reasoning 提供商 模型 密钥 提供者 金鑰",
            },
        ],
        renderActions: () =>
            ui.button({
                key: "providers-add",
                icon: "plus",
                text: I18n.T("providers.add"),
                variant: "neutral",
                disabled: current().status !== "ready",
                onPress: () => open(null),
            }),
        renderRow: (_view, props) => {
            const now = current();
            const provider = now.status === "ready" ? now.providers.find((item) => item.id === props.id) : undefined;
            return provider == null ? null : controls(provider);
        },
        render: () => {
            const now = current();
            // A provider the server doesn't run, such as one whose settings it refused, has no row of OpenCode's.
            const left =
                now.status === "ready" && now.running != null ? now.providers.filter((item) => !now.running.includes(item.id)) : [];
            return row.section(
                I18n,
                "providers",
                now,
                load,
                left.map((provider) =>
                    ui.settingsRow(
                        { key: `provider-left-${provider.id}`, title: provider.name, description: I18n.T("providers.inactive") },
                        controls(provider)
                    )
                ),
                now.status !== "ready"
                    ? []
                    : [...(now.providers.length === 0 ? [I18n.T("providers.empty")] : []), I18n.T("providers.storage")]
            );
        },
    });

    ctx.AddCommand({
        id: "providers",
        title: I18n.T("providers.command"),
        group: I18n.T("providers.command.group"),
        keywords: "provider api key model settings 提供商 模型",
        run: () => Layout.OpenSettings(PAGE),
    });
}

module.exports = { add };
