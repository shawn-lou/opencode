//! shiyou: which app this build is, and where its own server keeps its files and listens.
//!
//! An installed OpenCode keeps its server's sessions, sign-ins, config, cache and registration under
//! `~/.local/share/opencode`, `~/.config/opencode`, `~/.cache/opencode` and `~/.local/state/opencode`,
//! and listens on 0xC0DE. shiyou's server keeps them under shiyou's own app data and listens on a port
//! of its own, so shiyou never reads OpenCode's sessions, and never adopts, restarts or replaces an
//! OpenCode server. The folder and ports are the ones the Electron shiyou (up to 2.2.8) used, so its
//! sessions, providers and MCP servers stay. See `brand/README.md`.

use std::ffi::OsString;
use std::path::PathBuf;

/// The app's id on each release channel. A build without a channel (`cargo run`) shares `dev`'s server.
pub const APP_ID: &str = match option_env!("OPENCODE_RUNE_BUILD_CHANNEL") {
    Some(channel) if matches!(channel.as_bytes(), b"stable") => "com.shiyou.desktop",
    Some(channel) if matches!(channel.as_bytes(), b"beta") => "com.shiyou.desktop.beta",
    _ => "com.shiyou.desktop.dev",
};

/// The server's port: below 0x8000, which Windows hands out and reserves in blocks, and apart from
/// OpenCode's. Each channel runs its own server, so each has its own.
pub const SERVER_PORT: u16 = match option_env!("OPENCODE_RUNE_BUILD_CHANNEL") {
    Some(channel) if matches!(channel.as_bytes(), b"stable") => 0x51C0,
    Some(channel) if matches!(channel.as_bytes(), b"beta") => 0x51C1,
    _ => 0x51C2,
};

/// `http://127.0.0.1:<SERVER_PORT>`, the address to try when no registration names one.
pub const SERVER_URL: &str = match SERVER_PORT {
    0x51C0 => "http://127.0.0.1:20928",
    0x51C1 => "http://127.0.0.1:20929",
    _ => "http://127.0.0.1:20930",
};

/// The variables that send the app to another server. OpenCode's own names, `OPENCODE_SERVER_URL` and
/// `OPENCODE_SERVER_PASSWORD`, are what a user sets for an installed OpenCode, so shiyou ignores them.
pub const SERVER_URL_VAR: &str = "SHIYOU_SERVER_URL";
pub const SERVER_PASSWORD_VAR: &str = "SHIYOU_SERVER_PASSWORD";

/// The server's XDG roots by variable, each a folder of [`server_root`].
pub const ROOTS: [(&str, &str); 4] = [
    ("XDG_DATA_HOME", "data"),
    ("XDG_CONFIG_HOME", "config"),
    ("XDG_CACHE_HOME", "cache"),
    ("XDG_STATE_HOME", "state"),
];

/// The folder that holds the server's files: `server` in the app data of [`APP_ID`], under
/// `RUNE_DIRS_ROOT` in a run that has one.
pub fn server_root(var: impl Fn(&str) -> Option<OsString>) -> Option<PathBuf> {
    let dirs = rune_core::dirs::AppDirs::from_env(APP_ID, var)?;
    Some(dirs.config().join("server"))
}

/// The config folder of the server: its global `opencode.jsonc`, plugins and `service.json`.
pub fn server_config(var: impl Fn(&str) -> Option<OsString>) -> Option<PathBuf> {
    Some(server_root(var)?.join("config").join("opencode"))
}
