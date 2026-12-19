// shiyou: what the sections on OpenCode's own Settings pages are made of: the controls at the end of one of its rows,
// the rows of things it doesn't list (yet), and the lines under them.

const ui = require("@opencode/ui");

const NOTE = Object.freeze({ size: 12, weight: "regular", lineHeight: 16, color: "text-muted", wrap: true, selectable: true, px: 4 });
const DETAIL = Object.freeze({ size: 12, weight: "regular", lineHeight: 16, color: "text-muted", noWrap: true });

// What a row says about its item, then Edit when there is something to edit, then Remove. `names` holds the buttons'
// full names for screen readers and tooltips.
function controls(I18n, key, item) {
    return ui.row({ gap: 8, align: "center", shrink: false }, [
        ...(item.detail == null ? [] : [ui.text(item.detail, { ...DETAIL, key: `${key}-detail`, help: item.help })]),
        ...(item.onEdit == null
            ? []
            : [
                  ui.button({
                      key: `${key}-edit`,
                      text: I18n.T("edit"),
                      label: item.names.edit,
                      variant: "neutral",
                      onPress: item.onEdit,
                  }),
              ]),
        ui.iconButton({ key: `${key}-remove`, icon: "outline-trash", label: item.names.remove, onPress: item.onRemove }),
    ]);
}

// A section under OpenCode's rows. `page` is the section's state: `loading`, `failed` with what went wrong, or `ready`.
// `rows` are the items OpenCode's list leaves out, and `notes` the lines below.
function section(I18n, key, page, retry, rows, notes) {
    const failed = page.status === "failed";
    const listed = failed
        ? [ui.settingsRow({ key: `${key}-failed`, title: page.message }, ui.button({ key: `${key}-retry`, text: I18n.T("retry"), variant: "neutral", onPress: retry }))]
        : rows;
    return ui.col({ w: "full", gap: 12 }, [
        ...(listed.length === 0 ? [] : [ui.settingsList({ key: `${key}-rows` }, listed)]),
        ...(failed ? [] : notes.map((note, index) => ui.text(note, { ...NOTE, key: `${key}-note-${index}` }))),
    ]);
}

module.exports = { controls, section };
