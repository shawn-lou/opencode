//! shiyou: the controls a plugin adds to OpenCode's own Settings pages (`AddSettingsPage({ page })` on
//! `providers`, `mcps` or `skills`): `renderActions` in the page's header and `renderRow` at the end of
//! each of the host's rows. The section under the rows is drawn as on every host page
//! (`surfaces::settings_pages`). All three are about the app's own server, so a page that shows another
//! server's has none of them.

use std::hash::{DefaultHasher, Hash as _, Hasher as _};

use opencode_plugin_spec::SettingsPageSpec;
use opencode_ui::palette::Pal;
use rune::El;
use rune_psychoscript::Data;

use super::surfaces::{page_actions, page_specs, render_opt_lazy, want_asleep};
use crate::App;
use crate::plugin_host::services::map;
use crate::settings::pages::shiyou::host_page;

/// The surface key of a row's controls: `page-row:<section>:<row>`.
pub(crate) const ROW: &str = "page-row:";

/// Whether `page` is one of these pages, showing another server than the app's own.
pub(crate) fn hidden(app: &App, page: &str) -> bool {
    use crate::settings::host::SettingsHost as _;
    host_page(page).is_some() && !app.shows_own_server()
}

fn sections(app: &App, page: &str) -> Vec<(usize, SettingsPageSpec)> {
    if hidden(app, page) {
        return Vec::new();
    }
    let found: Vec<_> = page_specs(app, Some(page)).into_iter().map(|(i, _, spec, _)| (i, spec)).collect();
    want_asleep(app, &found, true);
    found
}

pub(crate) fn header_actions(app: &App, p: &Pal, page: &str) -> Option<El> {
    let drawn: Vec<El> = sections(app, page).iter().filter_map(|(i, spec)| page_actions(app, p, *i, spec)).collect();
    (!drawn.is_empty()).then(|| rune::row().gap(8.0).center_y().children(drawn))
}

pub(crate) fn row(app: &App, p: &Pal, page: &str, id: &str) -> Option<El> {
    let drawn: Vec<El> = sections(app, page).iter().filter_map(|(i, spec)| row_controls(app, p, *i, spec, id)).collect();
    (!drawn.is_empty()).then(|| rune::row().gap(8.0).center_y().children(drawn))
}

fn row_controls(app: &App, p: &Pal, i: usize, spec: &SettingsPageSpec, id: &str) -> Option<El> {
    let f = rune::Tracked::untracked(&app.plugins).list[i]
        .half
        .contribs
        .borrow()
        .settings_pages
        .iter()
        .find(|c| c.spec.id == spec.id)
        .and_then(|c| c.f("renderRow").cloned())?;
    let mut hash = DefaultHasher::new();
    id.hash(&mut hash);
    let surface = [ROW, spec.id.as_str(), ":", id].concat();
    render_opt_lazy(app, p, i, &surface, &f, hash.finish(), || map([("id", Data::String(id.to_owned()))]))
}
