#!/usr/bin/env bash
set -euo pipefail

version=6.5.438
archive="pdfjs-${version}-legacy-dist.zip"
assets="$(dirname "$0")/../assets/pdfjs"
mkdir -p "$assets"
if [[ -f "$assets/$version/web/viewer.html" ]]; then
  exit 0
fi

work=$(mktemp -d "$assets/.prepare-XXXXXX")
trap 'rm -rf -- "$work"' EXIT
curl --fail --location --silent --show-error --retry 3 --max-time 120 \
  "https://github.com/mozilla/pdf.js/releases/download/v$version/$archive" -o "$work/$archive"
printf '%s  %s\n' 55138aa33b5f1f6f68809895338b947f395f344eb6381d424b2420d6daa6a844 "$work/$archive" | sha256sum --check
unzip -q "$work/$archive" -x '*.map' 'web/compressed.tracemonkey-pldi-09.pdf' -d "$work/dist"
mv -Tn "$work/dist" "$assets/$version"
