#!/bin/bash
# Собирает Bastion.app из готовой программы, а с --dmg — и образ диска для установки.
# bundle.sh <программа> <папка> [--dmg]
set -euo pipefail
bin=$1 out=$2
root=$(cd "$(dirname "$0")/../.." && pwd)
version=$(sed -n 's/^version = "\(.*\)"/\1/p' "$root/Cargo.toml" | head -1)
app=$out/Bastion.app

mkdir -p "$out"
rm -rf "$app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
cp "$bin" "$app/Contents/MacOS/bastion"
chmod 755 "$app/Contents/MacOS/bastion"
cp "$root/assets/macos/Bastion.icns" "$app/Contents/Resources/"
cp "$root/LICENSE" "$app/Contents/Resources/"
# Tor кладёт сюда packaging/macos/tor.sh; без него переключатель Tor в настройках недоступен.
[ -d "$root/target/tor-macos" ] && cp -R "$root/target/tor-macos" "$app/Contents/Resources/tor"
sed "s/@VERSION@/$version/g" "$root/packaging/macos/Info.plist" > "$app/Contents/Info.plist"
plutil -lint "$app/Contents/Info.plist"

# Подпись без сертификата Apple: без неё на Apple Silicon программа не запустится вовсе.
# Предупреждение «неизвестный разработчик» она не убирает — для этого нужен Apple Developer ID.
codesign --force --sign - --identifier io.github.whoamidevs.bastion "$app"
codesign --verify --strict --verbose=2 "$app"

if [ "${3:-}" = --dmg ]; then
  stage=$(mktemp -d)
  cp -R "$app" "$stage/"
  ln -s /Applications "$stage/Applications"
  dmg=$out/Bastion-$version-macOS.dmg
  rm -f "$dmg"
  # hdiutil иногда отвечает «Resource busy»: пробуем ещё раз.
  for try in 1 2 3; do
    hdiutil create -volname Bastion -srcfolder "$stage" -fs HFS+ -format UDZO -ov "$dmg" && break
    [ $try = 3 ] && exit 1
    sleep 5
  done
  hdiutil verify "$dmg"
  rm -rf "$stage"
fi
