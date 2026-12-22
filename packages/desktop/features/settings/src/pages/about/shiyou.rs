//! shiyou: the About page. It names the app and carries the attribution the MIT License asks for:
//! OpenCode, its copyright holder, the license text and the trademark notice. The third-party notices
//! stay one click away.

use opencode_i18n::t;
use opencode_ui::palette::Pal;
use opencode_ui::shiyou::{display_name, wordmark};
use rune::{El, col, text};

use super::BODY;

const LICENSE: &str = include_str!("../../../../../../../LICENSE");

/// The attribution in the languages this fork is used in; others read it in English.
fn based_on() -> &'static str {
    match opencode_i18n::locale().id() {
        "zh" => "基于 Anomaly Innovations, Inc. 的开源编码代理 OpenCode 构建。",
        "zht" => "基於 Anomaly Innovations, Inc. 的開源編碼代理 OpenCode 建構。",
        _ => "Based on OpenCode, the open source coding agent by Anomaly Innovations, Inc.",
    }
}

/// The license's paragraphs, each on one line for the page to wrap.
fn license() -> impl Iterator<Item = String> {
    LICENSE.split("\n\n").map(|paragraph| paragraph.split_whitespace().collect::<Vec<_>>().join(" ")).filter(|p| !p.is_empty())
}

pub(super) fn page(p: &Pal, version: El, notices: El) -> El {
    let line = |key: String, words: &str, color| {
        text(words.to_owned()).key(key).font(BODY).color(color).wrap().align(rune::Align::Center)
    };
    let content = col()
        .key("settings-about-content")
        .w_full()
        .max_w(560.0)
        .pt(80.0)
        .pb(80.0)
        .gap(24.0)
        .items_center()
        .child(wordmark(p, 390.0))
        .child(
            col()
                .key("settings-about-intro")
                .items_center()
                .gap(14.0)
                .child(line("name".into(), display_name(), p.text))
                .child(version),
        )
        .child(
            col()
                .key("settings-about-details")
                .w_full()
                .items_center()
                .gap(16.0)
                .child(line("based-on".into(), based_on(), p.muted))
                .child(line("trademark".into(), t!("settings.about.trademark"), p.muted))
                .child(notices),
        )
        .child(
            col()
                .key("settings-about-license")
                .w_full()
                .gap(8.0)
                .children(license().enumerate().map(|(k, words)| line(format!("license-{k}"), &words, p.faint)).collect::<Vec<_>>()),
        );
    col().key("settings-about").w_full().px(24.0).items_center().child(content)
}
