#!/bin/bash
# Скачивает Tor Expert Bundle от Tor Project для обоих видов Mac и собирает из них один
# в target/tor-macos — оттуда его берёт bundle.sh. Версия и SHA-256 закреплены
# в packaging/tor/bundle.json: другой файл в сборку не попадёт.
set -euo pipefail
root=$(cd "$(dirname "$0")/../.." && pwd)
pin() { python3 -c "import json,sys; d=json.load(open(sys.argv[1])); print(d['macos'][sys.argv[2]] if len(sys.argv)>2 else d['version'])" "$root/packaging/tor/bundle.json" "$@"; }
version=$(pin)
work=$root/target/tor-macos-parts out=$root/target/tor-macos
rm -rf "$work" "$out"
mkdir -p "$out/pluggable_transports"
for arch in aarch64 x86_64; do
  file=tor-expert-bundle-macos-$arch-$version.tar.gz
  mkdir -p "$work/$arch"
  # Прошлые версии Tor Project убирает с dist, но хранит в archive.
  for site in https://dist.torproject.org/torbrowser https://archive.torproject.org/tor-package-archive/torbrowser; do
    curl -fsSL --retry 3 -o "$work/$file" "$site/$version/$file" && break
  done
  echo "$(pin $arch)  $work/$file" | shasum -a 256 -c -
  tar -xzf "$work/$file" -C "$work/$arch"
done
# conjure-client не берём: таких мостов в Bastion нет.
for part in tor libevent-2.1.7.dylib pluggable_transports/lyrebird; do
  lipo -create -output "$out/$part" "$work/aarch64/tor/$part" "$work/x86_64/tor/$part"
  chmod 755 "$out/$part"
  codesign --force --sign - "$out/$part"
done
cp "$work/aarch64/tor/pluggable_transports/pt_config.json" "$out/pluggable_transports/"
# База стран: по ней Bastion показывает, где стоят узлы цепочки. Тексты лицензий — рядом.
cp "$work/aarch64/data/geoip" "$work/aarch64/data/geoip6" "$out/"
cp -R "$work/aarch64/docs" "$out/docs"
rm "$out/docs/conjure.txt"
chmod -R u+rwX,go+rX "$out"
"$out/tor" --version | head -1
rm -rf "$work"
echo "Готово: Tor $version в $out"
