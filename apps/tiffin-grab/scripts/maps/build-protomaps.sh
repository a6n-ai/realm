#!/bin/sh
# Builds the map assets TiffinGrab serves from the a6n-maps R2 bucket.
#   sh scripts/maps/build-protomaps.sh build <yyyymmdd>      (date of a build on maps.protomaps.com/builds)
#   sh scripts/maps/build-protomaps.sh upload --local|--remote
set -eu

# Every organization pin, delivery address and delivery zone must sit inside this box,
# or its map is blank.
BBOX="-80.9,43.0,-78.4,44.5"
ASSETS_SHA="028c18f713baecad011301ff7a69acc39bcc2ae7" # protomaps/basemaps-assets
BUCKET="a6n-maps"

app=$(cd "$(dirname "$0")/../.." && pwd)
out="$app/scripts/maps/out"

case "${1:-}" in
build)
  date=${2:?usage: build <yyyymmdd>}
  rm -rf "$out"
  mkdir -p "$out/r2/fonts" "$out/r2/sprites/v4" "$out/assets"
  pmtiles extract "https://build.protomaps.com/$date.pmtiles" "$out/r2/ontario-south.pmtiles" --bbox="$BBOX" --maxzoom=15
  curl -fsSL "https://github.com/protomaps/basemaps-assets/archive/$ASSETS_SHA.tar.gz" | tar -xzf - -C "$out/assets" --strip-components=1
  for font in "Noto Sans Regular" "Noto Sans Medium" "Noto Sans Italic" "Noto Sans Devanagari Regular v1"; do
    cp -R "$out/assets/fonts/$font" "$out/r2/fonts/$font"
  done
  cp "$out/assets/sprites/v4/light.json" "$out/assets/sprites/v4/light.png" \
    "$out/assets/sprites/v4/light@2x.json" "$out/assets/sprites/v4/light@2x.png" "$out/r2/sprites/v4/"
  rm -rf "$out/assets"
  ;;
upload)
  where=${2:?usage: upload --local|--remote}
  node -e '
    const fs = require("node:fs");
    const path = require("node:path");
    const root = process.argv[1];
    const list = fs.readdirSync(root, { recursive: true, withFileTypes: true })
      .filter((e) => e.isFile())
      .map((e) => path.join(e.parentPath, e.name))
      .map((file) => ({ key: path.relative(root, file), file }));
    fs.writeFileSync(process.argv[2], JSON.stringify(list));
  ' "$out/r2" "$out/upload.json"
  cd "$app" && pnpm exec wrangler r2 bulk put "$BUCKET" --filename "$out/upload.json" "$where"
  ;;
*)
  echo "usage: build <yyyymmdd> | upload --local|--remote" >&2
  exit 1
  ;;
esac
