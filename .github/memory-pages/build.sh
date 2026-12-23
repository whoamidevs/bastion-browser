#!/usr/bin/env bash
# Десять страниц для замера памяти: редактор кода, документация API, графики, схемы,
# текст, фотографии, лента, таблица, статья, поиск. Библиотеки — из npm, картинки рисует
# ImageMagick. build.sh <папка для сайта>
set -euo pipefail
OUT=$1
HERE=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$OUT"
TMP=$(mktemp -d)
cp "$HERE"/*.html "$HERE/api.json" "$OUT/"
cp "$HERE/../../README.md" "$OUT/readme.md"
cd "$TMP"
npm init -y >/dev/null
npm install --silent --ignore-scripts --no-audit --no-fund \
  echarts@6.1.0 mermaid@13.0.0 monaco-editor@0.58.0 swagger-ui-dist@5.36.0 marked@18.4.4 typescript@5.9.3
N=$TMP/node_modules
cp "$N/echarts/dist/echarts.min.js" "$N/mermaid/dist/mermaid.min.js" \
  "$N/swagger-ui-dist/swagger-ui-bundle.js" "$N/swagger-ui-dist/swagger-ui.css" "$OUT/"
cp "$N/marked/lib/marked.umd.js" "$OUT/marked.js"
cp "$N/typescript/lib/lib.dom.d.ts" "$OUT/code.txt"
mkdir -p "$OUT/monaco"
cp -r "$N/monaco-editor/min/vs" "$OUT/monaco/vs"
# Не однотонные: иначе движок и видеокарта хранили бы их дешевле настоящих фотографий.
for i in $(seq 0 23); do
  convert -size 1600x1200 -seed "$i" plasma:fractal -blur 0x2 -quality 82 "$OUT/g$i.jpg"
done
convert -size 2400x1350 -seed 99 plasma:fractal -blur 0x2 -quality 82 "$OUT/lake.jpg"
