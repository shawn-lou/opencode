// shiyou: the MCP servers of the server's global configuration file on OpenCode's Settings > Extensions > MCPs: Add
// server in the tab's header, and Edit and Remove before the switch on their rows, which open `mcp_editor.js`. OpenCode's
// own row shows the connection, and turns it on and off. The server plugin `shiyou.mcp-config` edits the file.

const ui = require("@opencode/ui");
const rpc = require("./rpc");
const row = require("./row");
const editor = require("./mcp_editor");

const PAGE = "mcps";
const RPC = "shiyou.mcp-config";

function add(ctx) {
    const I18n = ctx.GetService("I18n");
    const Server = ctx.GetService("Server");
    const Dialog = ctx.GetService("Dialog");
    const Toast = ctx.GetService("Toast");
    const Layout = ctx.GetService("Layout");
    const changed = ctx.CreateSignal();

    // `idle` until the tab first shows, then `loading`, `ready` with the file, its servers and the names of those the
    // server knows, or `failed` with the message.
    let page = { status: "idle" };
    let request = 0;

    async function load() {
        const current = ++request;
        if (page.status !== "ready") {
            page = { status: "loading" };
            changed.Fire();
        }
        const result = await rpc.call(Server, RPC, "list", {});
        const known = result.ok ? await rpc.data(Server, "/api/mcp") : null;
        // A newer read answers for this one.
        if (current !== request) {
            return;
        }
        if (!result.ok) {
            page = { status: "failed", message: I18n.T("mcp.load.error") };
        } else if (result.output.broken) {
            page = { status: "failed", message: I18n.T("mcp.failure.broken", { file: result.output.file }) };
        } else {
            page = {
                status: "ready",
                file: result.output.file,
                servers: result.output.servers,
                known: known == null ? null : known.map((server) => server.name),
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

    // The agent and editors change the file too, and the server learns of a new one a moment after it is saved.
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

    function controls(server) {
        return row.controls(I18n, `mcp-${server.name}`, {
            names: { edit: I18n.T("mcp.edit", { name: server.name }), remove: I18n.T("mcp.remove", { name: server.name }) },
            onEdit: () => form.open(server),
            onRemove: () => remove(server),
        });
    }

    ctx.AddSettingsPage({
        id: PAGE,
        page: "mcps",
        title: I18n.T("mcp.title"),
        entries: [
            {
                id: "shiyou-mcp",
                title: I18n.T("mcp.dialog.add"),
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
                disabled: current().status !== "ready",
                onPress: () => form.open(null),
            }),
        renderRow: (_view, props) => {
            const now = current();
            const server = now.status === "ready" ? now.servers.find((item) => item.name === props.id) : undefined;
            return server == null ? null : controls(server);
        },
        render: () => {
            const now = current();
            // A server saved a moment ago, or one the server refused, has no row of OpenCode's.
            const left =
                now.status === "ready" && now.known != null ? now.servers.filter((item) => !now.known.includes(item.name)) : [];
            return row.section(
                I18n,
                "mcp",
                now,
                load,
                left.map((server) =>
                    ui.settingsRow(
                        {
                            key: `mcp-left-${server.name}`,
                            title: server.name,
                            description: server.type === "local" ? server.command : server.url,
                        },
                        controls(server)
                    )
                ),
                now.status !== "ready"
                    ? []
                    : [...(now.servers.length === 0 ? [I18n.T("mcp.empty")] : []), I18n.T("mcp.file", { file: now.file })]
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
