#!/usr/bin/env bash
# THROWAWAY: gets ASTAP's D05 star database (102 MB), which build.sh puts in the APK, and prints the path of the zip.
# It is kept in build/cache (never committed) and downloaded again only when missing or damaged.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
cache=${STAR_CACHE:-$here/build/cache}
file=$cache/d05_star_database.zip
url=https://sourceforge.net/projects/astap-program/files/star_databases/d05_star_database.zip/download
sha=39d59b73cb960fa0956c35162e70b09a8af10ef20a1e8f5cae7b77d48be5ce31
right() { [ -f "$1" ] && echo "$sha  $1" | sha256sum -c --status; }

if right "$file"; then
  echo "Star database: from the cache" >&2
else
  echo "Star database: downloading 102 MB" >&2
  mkdir -p "$cache"
  # Under another name until it is checked, so that an interrupted download is never taken for the database.
  part=$(mktemp "$cache/part.XXXX")
  trap 'rm -f "$part"' EXIT
  curl -fsSL --retry 3 "$url" -o "$part"
  right "$part" || { echo "Star database: not the expected file. Has SourceForge changed it?" >&2; exit 1; }
  mv "$part" "$file"
fi
echo "$file"
