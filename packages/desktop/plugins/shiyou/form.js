// shiyou: the pieces both editors' forms are made of.

const ui = require("@opencode/ui");

const LABEL = Object.freeze({ size: 12, weight: "medium", lineHeight: 16, color: "text-chrome", noWrap: true });
const HINT = Object.freeze({ size: 12, weight: "regular", lineHeight: 16, color: "text-muted", wrap: true });
const ERROR = Object.freeze({ size: 12, weight: "regular", lineHeight: 16, color: "status-danger", wrap: true, role: "alert" });
const CELL = Object.freeze({ grow: 1, shrink: true, minW: 0 });

// A labelled control, with a line of help or what is wrong with it under it.
function labelled(key, label, control, hint, error) {
    const items = [ui.text(label, LABEL), control];
    if (error != null) {
        items.push(ui.text(error, ERROR));
    } else if (hint != null) {
        items.push(ui.text(hint, HINT));
    }
    return ui.col({ key, w: "full", gap: 6 }, items);
}

// A select is shorter than a field: this box puts it on a line with one.
function line(node) {
    return ui.row({ w: "full", h: 28, align: "center" }, [node]);
}

// Controls side by side in equal widths.
function pair(left, right) {
    return ui.row({ w: "full", gap: 16, align: "start" }, [ui.col(CELL, {}, [left]), ui.col(CELL, {}, [right])]);
}

// A dialog's body: its header, the scrolling form, and under it the buttons, beside why the last save did not happen.
function dialog(key, title, body, failure, actions, fill) {
    return ui.col({ key, w: "full", h: fill ? "full" : undefined, shrink: true, minH: 0 }, [
        ui.dialogHeader({ title }),
        ui.col({ w: "full", grow: fill ? 1 : undefined, shrink: true, minH: 0, scrollY: true, px: 16, pt: 8, pb: 16, gap: 20 }, body),
        ui.row({ w: "full", pad: 16, gap: 8, align: "center" }, [
            failure == null
                ? ui.spacer()
                : ui.text(failure, { ...ERROR, key: `${key}-failure`, grow: 1, shrink: true, minW: 0 }),
            ...actions,
        ]),
    ]);
}

module.exports = { LABEL, HINT, ERROR, labelled, line, pair, dialog };
