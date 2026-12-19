//! shiyou: the pages of OpenCode's Settings that a plugin adds controls to, for the app's own server:
//! Providers, and the MCPs and Skills tabs of Extensions. There `AddSettingsPage({ page })` puts its
//! `renderActions` in the page's header, its `renderRow` at the end of the host's rows and its `render`
//! under them (`plugins/shiyou`). A page of another server stays OpenCode's.

use opencode_ui::palette::Pal;
use rune::{El, row};

use super::{ExtensionsTab, Page};
use crate::host::SettingsHost;

pub const PROVIDERS: &str = "providers";
pub const MCPS: &str = "mcps";
pub const SKILLS: &str = "skills";

/// The page a contract's host page (`HostSettingsPage`) stands for, and its tab.
pub fn host_page(id: &str) -> Option<(Page, Option<ExtensionsTab>)> {
    match id {
        PROVIDERS => Some((Page::Providers, None)),
        MCPS => Some((Page::Extensions, Some(ExtensionsTab::Mcps))),
        SKILLS => Some((Page::Extensions, Some(ExtensionsTab::Skills))),
        _ => None,
    }
}

/// Whether a section on host page `id` draws on `page`.
pub fn draws_on(id: &str, page: &Page) -> bool {
    host_page(id).map_or_else(|| id == page.id(), |(host, _)| host == *page)
}

/// Opens the page `id` stands for, at its tab.
pub fn show_tab(s: &mut dyn SettingsHost, id: &str) {
    if let Some((_, Some(tab))) = host_page(id) {
        s.settings_pages_mut().tab = tab;
    }
}

/// The plugin's controls for row `id` of host page `page`, before the row's own.
pub(super) fn row_controls(s: &dyn SettingsHost, p: &Pal, page: &str, id: &str, own: Option<El>) -> Option<El> {
    let Some(controls) = s.plugin_row(p, page, id) else { return own };
    Some(row().gap(8.0).center_y().child(controls).children(own))
}
