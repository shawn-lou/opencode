// shiyou: Settings > MCP servers. Lists the MCP servers of the server's global configuration file with each one's
// connection, and opens `mcp_editor.js` to add or change one. OpenCode's Extensions > MCPs only shows them, and turns
// them on and off. The server plugin `shiyou.mcp-config` edits the file.

const ui = require("@opencode/ui");
const rpc = require("./rpc");
const editor = require("./mcp_editor");

const PAGE = "shiyou-mcp";
const RPC = "shiyou.mcp-config";
const NOTE = Object.freeze({ size: 12, weight: "regular", lineHeight: 16, color: "text-muted", wrap: true, selectable: true, px: 4 });

// How each connection status reads; the server's other statuses show as they are.
const STATUS = Object.freeze({
    connected: { key: "mcp.status.connected", color: "status-success" },
    pending: { key: "mcp.status.pending", color: "text-muted" },
    disabled: { key: "mcp.status.disabled", color: "text-muted" },
    failed: { key: "mcp.status.failed", color: "status-danger" },
    needs_auth: { key: "mcp.status.needs_auth", color: "status-warning" },
});

function add(ctx) {
    const I18n = ctx.GetService("I18n");
    const Server = ctx.GetService("Server");
    const Dialog = ctx.GetService("Dialog");
    const Toast = ctx.GetService("Toast");
    const Layout = ctx.GetService("Layout");
    const changed = ctx.CreateSignal();

    // `idle` until the page first shows, then `loading`, `ready` with the file and its servers, or `failed`.
    let page = { status: "idle" };
    // Each connected server's status by name.
    let connections = {};
    let request = 0;

    async function load() {
        const current = ++request;
        if (page.status !== "ready") {
            page = { status: "loading" };
            changed.Fire();
        }
        const result = await rpc.call(Server, RPC, "list", {});
        const live = result.ok ? await Server.RequestAsync("GET", "/api/mcp", undefined, rpc.LOCAL) : null;
        // A newer read answers for this one.
        if (current !== request) {
            return;
        }
        if (live != null && live.ok && live.json != null && Array.isArray(live.json.data)) {
            connections = Object.fromEntries(live.json.data.map((server) => [server.name, server.status]));
        }
        page = result.ok ? { status: "ready", ...result.output } : { status: "failed" };
        changed.Fire();
    }

    function refresh() {
        if (page.status === "ready" || page.status === "failed") {
            task.spawn(load);
        }
    }

    // The agent and editors change the file too, and servers connect a moment after it is saved.
    Server.OnEvent("config.updated", { server: "local" }).Connect(refresh);
    Server.OnEvent("mcp.status.changed", { server: "local" }).Connect(refresh);

    const form = editor.create(ctx, {
        saved: (name) => {
            Toast.Success(I18n.T("mcp.saved", { name }));
            task.spawn(load);
        },
        file: () => (page.status === "ready" ? page.file : ""),
    });

    async function remove(server) {
        const confirmed = await Dialog.ConfirmAsync({
            title: I18n.T("mcp.remove", { name: server.name }),
            body: I18n.T("mcp.remove.confirm", { name: server.name }),
            confirmLabel: I18n.T("remove"),
            cancelLabel: I18n.T("cancel"),
            destructive: true,
        });
        if (!confirmed) {
            return;
        }
        const result = await rpc.call(Server, RPC, "remove", { name: server.name });
        if (!result.ok) {
            Toast.Error(I18n.T("mcp.failure.request", { error: result.message }));
        } else if (!result.output.ok) {
            Toast.Error(I18n.T("mcp.failure.broken", { file: page.status === "ready" ? page.file : "" }));
        }
        await load();
    }

    function status(server) {
        const live = connections[server.name];
        if (live == null) {
            return null;
        }
        const known = STATUS[live.status];
        return ui.text(known == null ? live.status : I18n.T(known.key), {
            size: 12,
            lineHeight: 16,
            color: known == null ? "text-muted" : known.color,
            noWrap: true,
            help: typeof live.error === "string" ? live.error : undefined,
        });
    }

    function row(server) {
        return ui.settingsRow(
            {
                key: `mcp-${server.name}`,
                id: `mcp-${server.name}`,
                title: server.name,
                description: server.type === "local" ? server.command : server.url,
            },
            ui.row({ gap: 8, align: "center", shrink: false }, [
                ...[status(server)].filter((node) => node != null),
                ui.button({
                    key: `mcp-edit-${server.name}`,
                    text: I18n.T("edit"),
                    label: I18n.T("mcp.edit", { name: server.name }),
                    variant: "neutral",
                    onPress: () => form.open(server),
                }),
                ui.iconButton({
                    key: `mcp-remove-${server.name}`,
                    icon: "outline-trash",
                    label: I18n.T("mcp.remove", { name: server.name }),
                    onPress: () => remove(server),
                }),
            ])
        );
    }

    function rows() {
        if (page.status === "failed") {
            return [
                ui.settingsRow(
                    { key: "mcp-failed", id: PAGE, title: I18n.T("mcp.load.error") },
                    ui.button({ key: "mcp-retry", text: I18n.T("retry"), variant: "neutral", onPress: load })
                ),
            ];
        }
        if (page.status !== "ready") {
            return [ui.settingsRow({ key: "mcp-loading", id: PAGE, title: I18n.T("mcp.loading") }, ui.loader())];
        }
        if (page.broken) {
            return [
                ui.settingsRow(
                    { key: "mcp-broken", id: PAGE, title: I18n.T("mcp.failure.broken", { file: page.file }) },
                    ui.button({ key: "mcp-retry", text: I18n.T("retry"), variant: "neutral", onPress: load })
                ),
            ];
        }
        if (page.servers.length === 0) {
            return [ui.settingsRow({ key: "mcp-empty", id: PAGE, title: I18n.T("mcp.empty") })];
        }
        return page.servers.map(row);
    }

    ctx.AddSettingsPage({
        id: PAGE,
        icon: "mcp",
        title: I18n.T("mcp.title"),
        description: I18n.T("mcp.description"),
        entries: [
            {
                id: PAGE,
                title: I18n.T("mcp.title"),
                description: I18n.T("mcp.description"),
                keywords: "mcp server tool command url add edit remove 服务器 工具 伺服器",
            },
        ],
        renderActions: () =>
            ui.button({
                key: "mcp-add",
                icon: "plus",
                text: I18n.T("mcp.add"),
                variant: "neutral",
                disabled: changed.Version() < 0 || page.status !== "ready" || page.broken,
                onPress: () => form.open(null),
            }),
        render: (view) => {
            if (page.status === "idle") {
                page = { status: "loading" };
                task.spawn(load);
            }
            return view.Memo("mcp", `${changed.Version()}:${I18n.Locale().id}`, () =>
                ui.col({ w: "full", gap: 12 }, [
                    ui.settingsList({}, rows()),
                    ...(page.status === "ready" ? [ui.text(I18n.T("mcp.file", { file: page.file }), NOTE)] : []),
                ])
            );
        },
    });

    ctx.AddCommand({
        id: "mcp",
        title: I18n.T("mcp.command"),
        group: "MCP",
        keywords: "mcp server settings add edit 服务器",
        run: () => Layout.OpenSettings(PAGE),
    });
}

module.exports = { add };
