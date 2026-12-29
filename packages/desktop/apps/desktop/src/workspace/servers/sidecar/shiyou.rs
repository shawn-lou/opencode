//! shiyou: what the app gives its own background server: folders apart from an installed OpenCode's
//! (`opencode_kit::shiyou`), a port of its own, the providers file of Settings › Providers, and
//! the plugins and skills of `packages/shiyou`.

#![forbid(unsafe_code)]

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use opencode_kit::shiyou::{ROOTS, SERVER_PORT};

/// The user's own XDG folders and `OPENCODE_CONFIG`, as JSON. The server hands them back to the
/// terminals and tools it starts (`packages/util/src/shiyou-user-env.ts`).
const USER_XDG: &str = "SHIYOU_USER_XDG";
const USER_CONFIG: &str = "SHIYOU_USER_CONFIG";
/// The port for a server the CLI starts by itself, such as `opencode service start` does.
const PORT: &str = "SHIYOU_SERVER_PORT";
/// The folder of the skills that ship with shiyou, which the skills plugin adds to the server.
const SKILLS: &str = "SHIYOU_SKILLS";

/// The plugins shiyou gives its server, by file name: they turn off OpenCode's sign-in and models,
/// point the agent and Settings at the server's own config file, keep the user's providers, import
/// skills and add the ones that ship with shiyou, and give the skill creator its tools. `bun run build`
/// and, for the last one, `bun run skills` in `packages/shiyou` make them.
const PLUGINS: [(&str, &str); 5] = [
    ("shiyou-hide-opencode.js", include_str!("../../../../../../../shiyou/dist-plugins/shiyou-hide-opencode.js")),
    ("shiyou-mcp-config.js", include_str!("../../../../../../../shiyou/dist-plugins/shiyou-mcp-config.js")),
    ("shiyou-providers.js", include_str!("../../../../../../../shiyou/dist-plugins/shiyou-providers.js")),
    ("shiyou-skill-creator.js", include_str!("../../../../../../../shiyou/dist-plugins/shiyou-skill-creator.js")),
    ("shiyou-skills.js", include_str!("../../../../../../../shiyou/dist-plugins/shiyou-skills.js")),
];

fn root() -> Option<PathBuf> {
    opencode_kit::shiyou::server_root(|key| std::env::var_os(key))
}

fn config() -> Option<PathBuf> {
    opencode_kit::shiyou::server_config(|key| std::env::var_os(key))
}

/// The skills beside the bundled CLI, or this checkout's in a debug build.
fn skills() -> Option<PathBuf> {
    let bundled = super::cli::find_bundled_cli(false).and_then(|cli| Some(cli.parent()?.join("skills")));
    let checkout = cfg!(debug_assertions).then(|| Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../shiyou/skills"));
    bundled.into_iter().chain(checkout).find(|folder| folder.join("index.json").is_file())
}

/// Points `env`, the environment the server starts with, at shiyou's folders, skills and providers file,
/// with the user's own values beside them. Run once the login shell's variables are in.
pub(super) fn apply_env(env: &mut BTreeMap<String, String>) {
    let (Some(root), Some(config)) = (root(), config()) else { return };
    let user: serde_json::Map<String, serde_json::Value> =
        ROOTS.iter().map(|(key, _)| ((*key).to_owned(), value(env, key))).collect();
    env.insert(USER_XDG.into(), serde_json::Value::Object(user).to_string());
    env.insert(USER_CONFIG.into(), value(env, "OPENCODE_CONFIG").to_string());
    env.insert(PORT.into(), SERVER_PORT.to_string());
    for (key, folder) in ROOTS {
        set(env, key, &root.join(folder));
    }
    set(env, "OPENCODE_CONFIG", &config.join("shiyou-providers.json"));
    if let Some(skills) = skills() {
        if cfg!(windows) && let Some(root) = skills.parent() {
            document_tools(env, &root.join("runtime"));
        }
        set(env, SKILLS, &skills);
    }
}

// The bundled CLI itself may be staged in a separate data folder. Use the same install root
// as the skills. Native PTYs and local MCP processes also inherit this environment.
fn document_tools(env: &mut BTreeMap<String, String>, tools: &Path) {
    let original = super::shell_env::lookup_env(Some(env), "PATH").unwrap_or_default();
    let paths = ["python", "node", "pandoc", "poppler/Library/bin", "qpdf/bin", "ocr", "LibreOffice/program"]
        .map(|dir| tools.join(dir));
    if let Ok(path) = std::env::join_paths(paths.into_iter().chain(std::env::split_paths(&original))) {
        set(env, "PATH", Path::new(&path));
    }
    set(env, "SHIYOU_RUNTIME", tools);
    set(env, "NODE_PATH", &tools.join("node/node_modules"));
    set(env, "TESSDATA_PREFIX", &tools.join("ocr/tessdata"));
    set(env, "IMPECCABLE_BIN", &tools.with_file_name("skills").join("impeccable/scripts/bin/windows-x64/impeccable.exe"));
    env.retain(|k, _| !k.eq_ignore_ascii_case("NODE_OPTIONS"));
    // NODE_OPTIONS interprets backslashes inside double quotes as escapes.
    let preload = tools.join("node/intranet.cjs").to_string_lossy().replace('\\', "/");
    env.insert("NODE_OPTIONS".into(), format!(r#"--require "{preload}""#));
    for (key, value) in [
        ("PIP_NO_INDEX", "1"), ("PIP_DISABLE_PIP_VERSION_CHECK", "1"), ("PIP_CONFIG_FILE", "NUL"),
        ("UV_OFFLINE", "1"), ("NPM_CONFIG_OFFLINE", "true"), ("NPM_CONFIG_UPDATE_NOTIFIER", "false"),
        ("CARGO_NET_OFFLINE", "true"), ("GOPROXY", "off"), ("GOTOOLCHAIN", "local"),
        ("OPENCODE_DISABLE_MODELS_FETCH", "1"), ("OPENCODE_DISABLE_AUTOUPDATE", "1"),
    ] {
        env.retain(|k, _| !k.eq_ignore_ascii_case(key));
        env.insert(key.into(), value.into());
    }
}

/// Whether [`apply_env`] sets `key`, so a saved service environment can't move the server's files.
pub(super) fn owns(key: &str) -> bool {
    if cfg!(windows) && [
        "PATH", "NODE_PATH", "NODE_OPTIONS", "TESSDATA_PREFIX", "SHIYOU_RUNTIME", "IMPECCABLE_BIN",
        "PIP_NO_INDEX", "PIP_DISABLE_PIP_VERSION_CHECK", "PIP_CONFIG_FILE", "UV_OFFLINE",
        "NPM_CONFIG_OFFLINE", "NPM_CONFIG_UPDATE_NOTIFIER", "CARGO_NET_OFFLINE", "GOPROXY", "GOTOOLCHAIN",
        "OPENCODE_DISABLE_MODELS_FETCH", "OPENCODE_DISABLE_AUTOUPDATE",
    ].iter().any(|name| name.eq_ignore_ascii_case(key)) {
        return true;
    }
    let ours = [USER_XDG, USER_CONFIG, PORT, SKILLS, "OPENCODE_CONFIG"];
    ROOTS.iter().map(|(root, _)| *root).chain(ours).any(|name| name.eq_ignore_ascii_case(key))
}

/// The variable as JSON: its text, or null when the user has none.
fn value(env: &BTreeMap<String, String>, key: &str) -> serde_json::Value {
    super::shell_env::lookup_env(Some(env), key)
        .and_then(|v| v.into_string().ok())
        .filter(|v| !v.is_empty())
        .map_or(serde_json::Value::Null, serde_json::Value::String)
}

/// Sets a variable, in place of any other spelling of its name on Windows.
fn set(env: &mut BTreeMap<String, String>, key: &str, path: &Path) {
    if cfg!(windows) {
        env.retain(|existing, _| !existing.eq_ignore_ascii_case(key));
    }
    env.insert(key.to_owned(), path.to_string_lossy().into_owned());
}

/// Gets shiyou's plugins in place for the server and returns the arguments that put it on shiyou's
/// port, never an installed OpenCode service's.
pub(super) fn prepare() -> [String; 2] {
    install_plugins();
    ["--port".into(), SERVER_PORT.to_string()]
}

/// Keeps the server's copies of shiyou's plugins current. A copy that can't be written is logged, and
/// the server still starts.
fn install_plugins() {
    let Some(folder) = config().map(|config| config.join("plugins")) else { return };
    for (name, source) in PLUGINS {
        if let Err(error) = install(&folder, name, source) {
            eprintln!("shiyou: could not install the server plugin {name}: {error}");
        }
    }
}

// The server watches the folder, so a changed copy replaces the old one in one rename.
fn install(folder: &Path, name: &str, source: &str) -> std::io::Result<()> {
    let target = folder.join(name);
    if std::fs::read(&target).is_ok_and(|current| current == source.as_bytes()) {
        return Ok(());
    }
    std::fs::create_dir_all(folder)?;
    let temporary = folder.join(format!(".{name}.{}.tmp", std::process::id()));
    std::fs::write(&temporary, source)?;
    std::fs::rename(&temporary, &target).inspect_err(|_| {
        std::fs::remove_file(&temporary).ok();
    })
}
