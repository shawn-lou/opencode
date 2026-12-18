// shiyou: Settings > Model providers. Lists the providers the user added with their own API and key, and opens
// `provider_editor.js` to add or change one. The server plugin `shiyou.providers` keeps them.

const ui = require("@opencode/ui");
const rpc = require("./rpc");
const editor = require("./provider_editor");

const PAGE = "shiyou-providers";
const RPC = "shiyou.providers";
const NOTE = Object.freeze({ size: 12, weight: "regular", lineHeight: 16, color: "text-muted", wrap: true, px: 4 });

function add(ctx) {
    const I18n = ctx.GetService("I18n");
    const Server = ctx.GetService("Server");
    const Dialog = ctx.GetService("Dialog");
    const Toast = ctx.GetService("Toast");
    const Layout = ctx.GetService("Layout");
    const changed = ctx.CreateSignal();

    // `idle` until the page first shows, then `loading`, `ready` with the list, or `failed` with the message key.
    let page = { status: "idle" };
    let request = 0;

    async function load() {
        const current = ++request;
        if (page.status !== "ready") {
            page = { status: "loading" };
            changed.Fire();
        }
        const result = await rpc.call(Server, RPC, "list", {});
        // A newer read answers for this one.
        if (current !== request) {
            return;
        }
        if (result.ok) {
            page = { status: "ready", providers: result.output.providers };
        } else {
            page = { status: "failed", message: result.type === "unreadable" ? "providers.load.error" : "providers.unavailable" };
        }
        changed.Fire();
    }

    // The server reads the file again when it changes, whoever changed it: another window, say.
    Server.OnEvent("config.updated", { server: "local" }).Connect(() => {
        if (page.status === "ready" || page.status === "failed") {
            task.spawn(load);
        }
    });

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

    function row(provider) {
        const summary = [
            I18n.T(`protocol.${provider.protocol}`),
            provider.baseURL,
            I18n.T("providers.models", { count: provider.models.length }),
        ].join(" · ");
        return ui.settingsRow(
            { key: `provider-${provider.id}`, id: `provider-${provider.id}`, title: `${provider.name} (${provider.id})`, description: summary },
            ui.row({ gap: 4, align: "center" }, [
                ui.button({
                    key: `provider-edit-${provider.id}`,
                    text: I18n.T("edit"),
                    label: I18n.T("providers.edit", { name: provider.name }),
                    variant: "neutral",
                    onPress: () => open(provider),
                }),
                ui.iconButton({
                    key: `provider-remove-${provider.id}`,
                    icon: "outline-trash",
                    label: I18n.T("providers.remove", { name: provider.name }),
                    onPress: () => remove(provider),
                }),
            ])
        );
    }

    function rows() {
        if (page.status === "failed") {
            return [
                ui.settingsRow(
                    { key: "providers-failed", id: PAGE, title: I18n.T(page.message) },
                    ui.button({ key: "providers-retry", text: I18n.T("retry"), variant: "neutral", onPress: load })
                ),
            ];
        }
        if (page.status !== "ready") {
            return [ui.settingsRow({ key: "providers-loading", id: PAGE, title: I18n.T("providers.loading") }, ui.loader())];
        }
        if (page.providers.length === 0) {
            return [ui.settingsRow({ key: "providers-empty", id: PAGE, title: I18n.T("providers.empty") })];
        }
        return page.providers.map(row);
    }

    ctx.AddSettingsPage({
        id: PAGE,
        icon: "providers",
        title: I18n.T("providers.title"),
        description: I18n.T("providers.description"),
        entries: [
            {
                id: PAGE,
                title: I18n.T("providers.title"),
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
                disabled: changed.Version() < 0 || page.status !== "ready",
                onPress: () => open(null),
            }),
        render: (view) => {
            if (page.status === "idle") {
                page = { status: "loading" };
                task.spawn(load);
            }
            return view.Memo("providers", `${changed.Version()}:${I18n.Locale().id}`, () =>
                ui.col({ w: "full", gap: 12 }, [
                    ui.settingsList({}, rows()),
                    ui.text(I18n.T("providers.storage"), NOTE),
                ])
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
