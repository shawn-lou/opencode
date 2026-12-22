// shiyou: the prompt to add a provider while there is no model to use, as on a new install. It shows once each time the
// app runs, in one window, until there is a model. The host starts the plugin for it after launch (`background` in
// `plugin_host/runtime/boot.rs`).

const ui = require("@opencode/ui");
const form = require("./form");
const check = require("./setup_check");

const DIALOG = "setup";
const STEPS = Object.freeze(["setup.step.1", "setup.step.2", "setup.step.3"]);
const TEXT = Object.freeze({ size: 13, weight: "regular", lineHeight: 20, color: "text-chrome", wrap: true });

// `providers` is the Providers page: `openNew` opens its Add provider dialog, and `seen` says whether it has shown.
function add(ctx, providers) {
    const I18n = ctx.GetService("I18n");
    const Server = ctx.GetService("Server");
    const Models = ctx.GetService("Models");
    const Dialog = ctx.GetService("Dialog");
    // Shared by every window and by this plugin's later starts, until the app quits.
    const asked = ctx.GetService("Store").Memory("setup.asked", false);

    async function ask() {
        do {
            while (Dialog.AnyOpen()) {
                await task.wait(1);
            }
            if (asked.Get() || !(await check.missing(Server, Models))) {
                return;
            }
        } while (Dialog.AnyOpen());
        // Another window asked meanwhile, or the user found the page without being asked.
        if (asked.Get() || providers.seen()) {
            return;
        }
        asked.Set(true);
        Dialog.Open(DIALOG);
    }

    function step(key, index) {
        return ui.row({ key, w: "full", gap: 10, align: "start" }, [
            ui.box({ w: 20, h: 20, shrink: false, radius: 10, fill: "surface-1", align: "center", justify: "center" }, [
                ui.text(String(index + 1), { size: 12, weight: "medium", lineHeight: 16, color: "text-muted" }),
            ]),
            ui.col({ grow: 1, shrink: true, minW: 0 }, [ui.text(I18n.T(key), TEXT)]),
        ]);
    }

    ctx.AddDialog({
        id: DIALOG,
        title: I18n.T("setup.title"),
        size: "normal",
        render: () =>
            form.dialog(
                "setup",
                I18n.T("setup.title"),
                [
                    ui.text(I18n.T("setup.intro"), TEXT),
                    ui.col({ key: "setup-steps", w: "full", gap: 12 }, STEPS.map(step)),
                    ui.text(I18n.T("setup.hint"), form.HINT),
                ],
                null,
                [
                    ui.button({ key: "setup-later", text: I18n.T("setup.later"), variant: "neutral", onPress: () => Dialog.Close() }),
                    ui.button({
                        key: "setup-add",
                        text: I18n.T("providers.add"),
                        variant: "contrast",
                        autofocus: true,
                        onPress: () => providers.openNew(),
                    }),
                ],
                false
            ),
    });

    // A model that turns up while it asks, from another window say, answers it.
    Models.Changed.Connect(() => {
        if (Dialog.IsOpen(DIALOG) && Models.List().length > 0) {
            Dialog.Close();
        }
    });

    task.spawn(ask);
}

module.exports = { add };
