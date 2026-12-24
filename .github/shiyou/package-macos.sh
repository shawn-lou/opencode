#!/usr/bin/env bash
# shiyou: package-macos.sh <version> <cli> <dmg>: builds shiyou.app for Apple Silicon with this fork's CLI in it, ad-hoc
# signs it and wraps it in a drag-to-Applications DMG. Apple Silicon only runs signed code, and without an Apple
# Developer ID the app gets an ad-hoc signature instead (not notarized). No hardened runtime, so it needs no
# entitlements. It stamps the version into packages/desktop's Cargo.toml and Cargo.lock: restore them after a local run.
#
# PROFILE picks the Cargo profile. `release-thin` links in the memory a hosted runner has; `release`, OpenCode's own
# choice, needs about 10 GB for one rustc.
set -euo pipefail

version=$1
cli=$(cd "$(dirname "$2")" && pwd)/$(basename "$2")
dmg=$3
root=$(cd "$(dirname "$0")/../.." && pwd)
desktop=$root/packages/desktop
work=$(mktemp -d)

# The desktop starts the CLI beside it, so it must be this fork's: OpenCode's would not hand the user's folders back
# to terminals (see brand/README.md).
[ "$("$cli" --version)" = "opencode v$version" ] || { echo "::error::$cli is not version $version" >&2; exit 1; }

export OPENCODE_RUNE_VERSION=$version OPENCODE_RUNE_BUILD_CHANNEL=stable
export OPENCODE_RUNE_PROFILE=${PROFILE:-release-thin} OPENCODE_RUNE_BUNDLE_CLI=0
"$desktop/apps/desktop/scripts/set-crate-version.sh" "$desktop" "$version"
"$desktop/apps/desktop/scripts/build-app.sh" "$work"
app=$work/shiyou.app
[ -d "$app" ] || { echo "::error::build-app.sh made no shiyou.app" >&2; exit 1; }
install -m 0755 "$cli" "$app/Contents/Resources/opencode-cli"
printf '%s\n' "$version" > "$app/Contents/Resources/opencode-cli.version"
# The skills that ship with shiyou, which the desktop looks for beside the CLI.
cp -R "$root/packages/shiyou/skills" "$app/Contents/Resources/skills"

# Every nested Mach-O file and bundle, deepest first, then the app itself, like .github/release/sign-desktop-macos.sh.
list=$(mktemp)
{
  find "$app/Contents" -type f -print0 | while IFS= read -r -d '' file; do
    case "$(file -b --mime-type "$file")" in application/x-mach-binary*) printf '%s\n' "$file" ;; esac
  done
  find "$app/Contents" -type d \( -name '*.app' -o -name '*.framework' \) -print
} | awk -F/ '{ print NF "\t" $0 }' | sort -t "$(printf '\t')" -k1,1nr | cut -f2- > "$list"
echo "Ad-hoc signing $(wc -l < "$list" | tr -d ' ') items in $app"
while IFS= read -r item; do
  codesign --force --timestamp=none --sign - "$item"
done < "$list"
codesign --force --timestamp=none --sign - "$app"
codesign --verify --deep --strict --verbose=2 "$app"

name=$(basename "$app")
staging=$(mktemp -d)
ditto "$app" "$staging/$name"
ln -s /Applications "$staging/Applications"
mkdir -p "$(dirname "$dmg")"
# hdiutil now and then fails with "Resource busy" on hosted runners.
for attempt in 1 2 3; do
  if hdiutil create -volname "${name%.app}" -srcfolder "$staging" -fs HFS+ -format UDZO -ov "$dmg"; then break; fi
  [ "$attempt" = 3 ] && exit 1
  sleep 10
done
hdiutil verify "$dmg"
