//! shiyou (识油): the app's logo, wherever OpenCode's wordmark stood, and the switch fork-only edits
//! in OpenCode's files read. The source drawing is `brand/shiyou.svg` at the repository root.

use rune::{Color, El, Icon, el, icon, row};

use crate::palette::Pal;

/// True in this fork. `if SHIYOU` in a file of OpenCode's marks what the fork leaves out or draws in
/// another way, and keeps the original beside it, so an upstream sync merges cleanly.
pub const SHIYOU: bool = true;

/// OpenCode's built-in desktop plugins shiyou leaves out: the updater installs official OpenCode releases
/// over the app, usage shows OpenCode Go and Console budgets, services it turns off, and pairing lets
/// phones and other devices in, which shiyou doesn't offer. A packaged build doesn't embed them either
/// (`apps/desktop/build.rs`).
pub const EXCLUDED_PLUGINS: [&str; 5] = ["pairing", "updater", "usage", "ssh", "wsl"];

/// True while the interface is in Chinese, simplified or traditional, which calls the app 识油. The texts
/// that name it follow the same rule (`brand/generate-strings.ts`).
fn chinese() -> bool {
    matches!(opencode_i18n::locale().id(), "zh" | "zht")
}

/// The app's name in the interface's language. Only for display: ids, folders and files stay `shiyou`.
pub fn name() -> &'static str {
    if chinese() { "识油" } else { "shiyou" }
}

/// The app's name where it introduces itself: beside its Chinese one, unless that is its name already.
pub fn display_name() -> &'static str {
    if chinese() { name() } else { "shiyou (识油)" }
}

/// The size the paths below are drawn in: the proportions of OpenCode's 234 by 42 wordmark, with the
/// logo centred, so every place laid out for that one keeps its layout.
pub const VIEW_W: f32 = 624.0;
pub const VIEW_H: f32 = 112.0;

macro_rules! ring { () => { "M191.52 22.73C188.76 25.43 189.5 28.88 191.14 30.45C192.78 32.01 197.33 35.39 200.92 37.09C205.48 39.26 210.49 40.98 215.34 42.52C221.9 44.99 225.38 46.68 230.93 51.41C232.12 52.46 233.84 54.05 235.42 55.45C236.13 53.03 236.59 51.01 237.3 49.03C241.57 37.09 252.22 32.29 262.13 37.28C253.56 44.62 252.24 54.93 248.84 64.55C246.17 72.15 243.81 80.03 238.73 86.59C228.45 99.85 214.74 105.27 198.38 104.27C176.04 102.92 158.03 87.02 153.54 64.91C152.47 59.6 152.49 57.63 153.81 55.14C154.59 58.07 155.22 60.81 156.07 63.48C164.39 84.59 184.29 98.68 205.99 95.86C210.42 95.29 215.08 93.86 218.9 91.58C229.98 84.98 230.38 70.95 219.69 63.81C215.26 60.85 209.94 59.26 205.06 56.98C198.97 54.15 192.65 51.69 186.92 48.24C181.32 44.87 178.79 39.29 180.24 32.6C181.69 25.9 186.54 22.62 193.04 21.29C192.54 21.77 192.02 22.24 191.52 22.73Z" }; }
macro_rules! wave { () => { "M191.61 87.83C196.26 88.69 200.91 89.04 205.33 86.79C209.44 84.7 209.94 81.4 206.43 78.34C204.93 77.03 203.06 76.06 201.22 75.28C195.13 72.72 188.96 70.36 182.85 67.86C175.31 64.76 169.04 60.11 164.91 52.89C159.58 43.56 160.02 34.36 165.93 25.52C176.18 10.2 199.56 3.3 216.53 10.43C222.83 13.07 229.09 18.65 231.64 24.18C230.06 23.28 228.89 22.57 227.67 21.92C216.87 16.21 205.54 13.91 193.52 17.05C190.91 17.73 188.32 18.9 186.02 20.33C173.13 28.33 172.57 43.15 185.19 51.53C190.81 55.25 197.3 57.65 203.44 60.55C207.66 62.55 212.05 64.2 216.2 66.34C220.63 68.62 223.57 72.17 223.29 77.51C223.02 82.72 219.79 85.76 215.37 87.82C203.37 93.44 187.04 90.58 176.87 81.73C176.02 80.91 175.27 80 174.47 79.14C179.86 82.95 185.08 86.62 191.61 87.83Z" }; }
macro_rules! drop { () => { "M236.89 34.93C236.89 31.78 233.21 27.88 232 26.7C231.8 26.5 231.47 26.5 231.27 26.7C230.06 27.88 226.38 31.78 226.38 34.93C226.38 37.85 228.73 40.22 231.64 40.22C234.54 40.22 236.89 37.85 236.89 34.93Z" }; }
macro_rules! shi { () => { "M316.1 36.02L316.1 91.71L323.16 91.71L323.16 100L302.81 100L302.81 44.22L296 44.22L296 36.02L316.1 36.02ZM348.19 62.1L342.04 100L328.09 100L334.24 62.1L348.19 62.1ZM375.85 62.1L382 100L368.05 100L361.9 62.1L375.85 62.1ZM379.7 16L379.7 59.56L367.64 59.56L367.64 56.85L340.15 56.85L340.15 59.56L328.09 59.56L328.09 16L379.7 16ZM367.64 24.2L340.15 24.2L340.15 48.65L367.64 48.65L367.64 24.2ZM313.89 16L315.53 30.36L301.33 30.36L299.77 16L313.89 16Z" }; }
macro_rules! you { () => { "M393.22 32.9L388.71 16L401.67 16L406.27 32.9L393.22 32.9ZM472 29.29L472 99.92L458.87 99.92L458.87 98.36L423.09 98.36L423.09 99.92L409.96 99.92L409.96 29.29L423.09 29.29L426.62 29.29L434.99 29.29L434.99 16L446.89 16L446.89 29.29L472 29.29ZM393.55 53.08L388.71 35.61L401.67 35.61L406.6 53.08L393.55 53.08ZM434.99 38.15L423.09 38.15L423.09 59.31L434.99 59.31L434.99 38.15ZM458.87 59.31L458.87 38.15L446.89 38.15L446.89 59.31L458.87 59.31ZM399.05 100L386 100L393.22 56.85L406.27 56.85L399.05 100ZM423.09 68.25L423.09 89.42L434.99 89.42L434.99 68.25L423.09 68.25ZM446.89 89.42L458.87 89.42L458.87 68.25L446.89 68.25L446.89 89.42Z" }; }

/// The logo's shapes, for the first-launch splash to trace.
pub const OUTLINE: [&str; 5] = [ring!(), wave!(), drop!(), shi!(), you!()];

/// The mark in its colours and 识油 in the icon's, over the whole [`VIEW_W`] by [`VIEW_H`].
static LOGO: Icon = Icon::svg(
    "shiyou-logo",
    concat!(
        r##"<svg viewBox="0 0 624 112"><defs><linearGradient id="shiyou-drop" x1="0.5" y1="0.104" x2="0.5" y2="0.905"><stop stop-color="#C70009" offset="0"/><stop stop-color="#FFBF39" offset="1"/></linearGradient></defs>"##,
        r##"<path fill="#FFAF11" d=""##, ring!(), r##""/><path fill="#2877CC" d=""##, wave!(),
        r##""/><path fill="url(#shiyou-drop)" d=""##, drop!(),
        r##""/><path fill="currentColor" d=""##, shi!(), r##""/><path fill="currentColor" d=""##, you!(), r##""/></svg>"##,
    ),
);

/// 识油 is slate on light surfaces and follows the text colour on dark ones.
fn ink(p: &Pal) -> Color {
    if p.dark { p.text } else { rune::color::hex("#3B4B64").unwrap_or(p.text) }
}

/// The logo `w` wide in the wordmark's proportions, with the margins the artwork has there.
pub fn wordmark(p: &Pal, w: f32) -> El {
    let h = w * VIEW_H / VIEW_W;
    // An icon's box is square and fits its drawing in the middle.
    el().key("shiyou-logo")
        .role("img")
        .label(display_name())
        .size(w, h)
        .clip_soft(0.0)
        .dir(rune::Direction::Ltr)
        .child(icon(&LOGO, w).color(ink(p)).absolute(0.0, (h - w) / 2.0))
}

/// The new-session page's logo where OpenCode's wordmark stood: in a box 80% of up to 720 pt wide, on
/// the same whole points the first-launch splash draws it (`shell/view/splash.rs`). `width` is the
/// panel's, `top` the box's top in it.
pub fn new_session(p: &Pal, width: f32, top: Option<f32>) -> El {
    let width = f64::from(if width > 0.0 { width } else { 1280.0 });
    let w = 0.8 * (width - 48.0).min(720.0);
    let h = w * f64::from(VIEW_H / VIEW_W);
    let content = (width - 48.0).min(880.0);
    let x = 24.0 + (width - 48.0 - content) / 2.0 + (content - w) / 2.0;
    let y = f64::from(top.unwrap_or(0.0));
    let pitch = (w / 78.0).round().max(3.0);
    let at = [(x + (w - pitch * 78.0) / 2.0).round() - x, (y + (h - pitch * 14.0) / 2.0).round() - y];
    let boxed = el()
        .key("wordmark-box")
        .w(w as f32)
        .h(h as f32)
        .instant_changes()
        .child(wordmark(p, (pitch * 78.0) as f32).absolute(at[0] as f32, at[1] as f32));
    row().key("wordmark-row").w_full().justify_center().child(boxed)
}
