// shiyou: skill management on OpenCode's Settings > Extensions > Skills: Import skill in the tab's header, which unpacks a
// skill's zip into shiyou's own skills folder, and Delete on the rows of the skills there. Skills from a project, from
// `~/.claude` or from `~/.agents` belong to other tools too, so their rows have no controls. The server plugin
// `shiyou.skills` does the work, and sets the variables of a skill's `env.json` for the commands that run in it.

const ui = require("@opencode/ui");
const rpc = require("./rpc");
const row = require("./row");

const PAGE = "skills";
const RPC = "shiyou.skills";

function add(ctx) {
    const I18n = ctx.GetService("I18n");
    const Server = ctx.GetService("Server");
    const Dialog = ctx.GetService("Dialog");
    const Toast = ctx.GetService("Toast");
    const Layout = ctx.GetService("Layout");
    const Workspace = ctx.GetService("Workspace");
    const changed = ctx.CreateSignal();

    // `idle` until the tab first shows, then `loading`, `ready` with the folder and the skills in it, or `failed` with
    // the message.
    let page = { status: "idle" };
    let request = 0;
    // `idle`, or `importing` while the file picker is open and the zip is unpacked.
    let work = "idle";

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
        page = result.ok ? { status: "ready", ...result.output } : { status: "failed", message: I18n.T("skills.load.error") };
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

    Server.OnEvent("skill.updated", { server: "local" }).Connect(refresh);

    function confirm(title, body, action) {
        return Dialog.ConfirmAsync({
            title,
            body,
            confirmLabel: action,
            cancelLabel: I18n.T("cancel"),
            destructive: true,
        });
    }

    // Unpacks the zip; a skill that is here already is replaced once the user says so, and only that one.
    async function unpack(file) {
        const first = await rpc.call(Server, RPC, "import", { file });
        if (!first.ok || first.output.ok || first.output.problem !== "exists") {
            return first;
        }
        const name = first.output.id;
        const replace = await confirm(I18n.T("skills.replace", { name }), I18n.T("skills.replace.confirm", { name }), I18n.T("replace"));
        return replace ? rpc.call(Server, RPC, "import", { file, replace: name }) : null;
    }

    async function pick() {
        const files = await Workspace.PickFileAsync({ title: I18n.T("skills.pick"), extensions: ["zip", "skill"] });
        const file = files == null ? undefined : files[0];
        const result = file == null ? null : await unpack(file);
        // The user changed their mind.
        if (result == null) {
            return;
        }
        if (!result.ok) {
            Toast.Error(I18n.T("skills.failure"), result.message);
            return;
        }
        const output = result.output;
        if (!output.ok) {
            Toast.Error(I18n.T("skills.failure"), I18n.T(`skills.problem.${output.problem}`, { line: output.line }));
            return;
        }
        Toast.Success(
            I18n.T("skills.imported", { name: output.name }),
            output.variables.length === 0 ? undefined : I18n.T("skills.imported.variables", { names: output.variables.join(", ") })
        );
        await load();
    }

    async function start() {
        if (work !== "idle") {
            return;
        }
        work = "importing";
        changed.Fire();
        try {
            await pick();
        } finally {
            work = "idle";
            changed.Fire();
        }
    }

    async function remove(skill) {
        const { name } = skill;
        if (!(await confirm(I18n.T("skills.remove", { name }), I18n.T("skills.remove.confirm", { name }), I18n.T("delete")))) {
            return;
        }
        const result = await rpc.call(Server, RPC, "remove", { id: skill.id });
        if (!result.ok) {
            Toast.Error(I18n.T("skills.remove.error", { name }), result.message);
        }
        await load();
    }

    function controls(skill) {
        return row.controls(I18n, `skill-${skill.id}`, {
            detail:
                skill.problem != null
                    ? I18n.T("skills.variables.problem", { line: skill.problem.line })
                    : skill.variables.length === 0
                      ? null
                      : I18n.T("skills.variables", { count: skill.variables.length }),
            help: skill.variables.length === 0 ? undefined : skill.variables.join(", "),
            names: { remove: I18n.T("skills.remove", { name: skill.name }) },
            onRemove: () => remove(skill),
        });
    }

    ctx.AddSettingsPage({
        id: PAGE,
        page: "skills",
        title: I18n.T("skills.title"),
        entries: [
            {
                id: "shiyou-skills",
                title: I18n.T("skills.import"),
                description: I18n.T("skills.description"),
                keywords: "skill import zip delete remove env.json environment variables 技能 导入 删除 环境变量 匯入 刪除",
            },
        ],
        renderActions: () => {
            const ready = current().status === "ready";
            return ui.button({
                key: "skills-import",
                icon: "plus",
                text: I18n.T("skills.import"),
                variant: "neutral",
                disabled: !ready,
                loading: work === "importing",
                onPress: start,
            });
        },
        renderRow: (_view, props) => {
            const now = current();
            const skill = now.status === "ready" ? now.skills.find((item) => item.path === props.id) : undefined;
            return skill == null ? null : controls(skill);
        },
        render: (_view, props) => {
            const now = current();
            // A skill imported a moment ago, one the server can't read, or one behind another of the same name has no row
            // of OpenCode's.
            const left = now.status === "ready" ? now.skills.filter((item) => !props.rows.includes(item.path)) : [];
            return row.section(
                I18n,
                "skills",
                now,
                load,
                left.map((skill) =>
                    ui.settingsRow(
                        { key: `skill-left-${skill.id}`, title: skill.name, description: I18n.T("skills.unlisted") },
                        controls(skill)
                    )
                ),
                now.status !== "ready" ? [] : [I18n.T("skills.hint"), I18n.T("skills.folder", { folder: now.folder })]
            );
        },
    });

    ctx.AddCommand({
        id: "skills",
        title: I18n.T("skills.command"),
        group: I18n.T("skills.title"),
        keywords: "skill import zip delete settings 技能 导入 匯入",
        run: () => Layout.OpenSettings(PAGE),
    });
}

module.exports = { add };
