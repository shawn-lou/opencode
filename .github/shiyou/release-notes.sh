#!/usr/bin/env bash
# shiyou: release-notes.sh <version> < body > new-body: puts the version's section of RELEASE_NOTES.md into a GitHub
# Release body as "What's new", before "Downloads". It replaces the one already there, so it can run again.
set -euo pipefail

version=$1
file=$(dirname "$0")/RELEASE_NOTES.md
notes=$(awk -v heading="## $version" '/^## / { on = ($0 == heading); next } on' "$file" | sed '/./,$!d')
if [ -z "$notes" ]; then
  echo "::error::.github/shiyou/RELEASE_NOTES.md has no notes under '## $version'" >&2
  exit 1
fi

# A body edited on github.com has CRLF line ends.
tr -d '\r' | NOTES=$notes awk '
  $0 == "## What\047s new" { skip = 1 }
  $0 == "## Downloads" && !done { skip = 0; done = 1; print "## What\047s new\n\n" ENVIRON["NOTES"] "\n" }
  !skip
  END { if (!done) { print "::error::The release body has no Downloads heading" > "/dev/stderr"; exit 1 } }
'
