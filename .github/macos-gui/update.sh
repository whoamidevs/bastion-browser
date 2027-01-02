#!/bin/bash
# Обновление одной кнопкой на настоящем Mac: программа стоит в «Программах», «GitHub» — свой сервер.
# update.sh <папка> <Bastion.app>
set -u
out=$1 src=$2
here=$(cd "$(dirname "$0")" && pwd)
work=$RUNNER_TEMP/update app=/Applications/Bastion.app stage=/Applications/.Bastion-update
mkdir -p "$out" "$work/files" "$work/dmg"
bad=0; need() { local what=$1; shift; if "$@"; then echo "ок: $what"; else echo "НЕ ТАК: $what"; bad=1; fi; }
version() { plutil -extract CFBundleShortVersionString raw -o - "$app/Contents/Info.plist"; }
ours() { pgrep -f '/Bastion.app/Contents/MacOS/bastion'; }
until_() { local n=$1; shift; for _ in $(seq "$n"); do "$@" > /dev/null 2>&1 && return 0; sleep 1; done; return 1; }
quit() { pkill -f '/Bastion.app/Contents/MacOS/bastion'; until_ 15 eval '! ours'; pkill -9 -f '/Bastion.app/Contents/MacOS/bastion'; }

# Образ версии 9.9.9 из той же сборки.
cp -R "$src" "$work/dmg/"; plist=$work/dmg/Bastion.app/Contents/Info.plist
for key in CFBundleShortVersionString CFBundleVersion; do plutil -replace $key -string 9.9.9 "$plist"; done
codesign --force --sign - --identifier io.github.whoamidevs.bastion "$work/dmg/Bastion.app"
dmg=$work/files/Bastion-9.9.9-macOS.dmg
until_ 3 hdiutil create -volname Bastion -srcfolder "$work/dmg" -fs HFS+ -format UDZO -ov "$dmg"
good="$(shasum -a 256 "$dmg" | cut -d' ' -f1)  Bastion-9.9.9-macOS.dmg"
rm -rf "$app" "$stage"; ditto "$src" "$app"; was=$(version)

# run <имя> <экран> <программа>: свой сервер и профиль на каждый запуск.
run() { name=$1; kill "${server:-}" 2>/dev/null; port=$((${port:-8130}+1))
  python3 "$here/update_server.py" $port "$work/files" > "$out/$name-http.log" 2>&1 & server=$!
  profile=$work/$name; mkdir -p "$profile"
  echo '{"onboarded":true,"usage_stats":false,"crash_reports":false,"adblock_updates":false,"discord":false}' > "$profile/settings.json"
  until_ 30 curl -s "http://127.0.0.1:$port/ready"
  open -n -a "$3" --env "BASTION_PROFILE=$profile" --env BASTION_NO_STATS=1 --env BASTION_UPDATE_URL=http://127.0.0.1:$port \
    --env "BASTION_UI_HASH=$2" --stdout "$out/$name.log" --stderr "$out/$name.err" --args "http://127.0.0.1:$port/page"; }
asked() { grep -q "$1" "$out/$name-http.log"; }
shot() { screencapture -x "$out/$name.png"; echo "--- $name $(date +%X)"; cat "$out/$name-http.log"; tail -n 15 "$out/$name.err"; }

run offer update "$app"; until_ 40 asked releases/latest; sleep 4; shot
need "новая версия предложена" asked releases/latest
quit

echo "$(printf '0%.0s' $(seq 64))  Bastion-9.9.9-macOS.dmg" > "$work/files/SHA256SUMS.txt"
run damaged update:install "$app"; until_ 60 asked '\.dmg'; sleep 5
# Сервер записал запрос, а образ ещё докачивается и сверяется: медленной машине пяти секунд мало.
until_ 30 [ ! -e "$stage" ]; shot
need "образ скачан" asked '\.dmg'
need "испорченный файл не поставлен" [ "$(version)" = "$was" ]
need "после ошибки рядом с программой ничего не осталось" [ ! -e "$stage" ]
need "после ошибки Bastion работает" ours
quit

echo "$good" > "$work/files/SHA256SUMS.txt"
mkdir -p "$work/image"; hdiutil attach "$dmg" -mountpoint "$work/image" -readonly -nobrowse -quiet
run from-image update:install "$work/image/Bastion.app"; until_ 40 asked releases/latest; sleep 6; shot
need "новая версия найдена" asked releases/latest
need "с образа диска обновление не скачивается" eval '! asked "\.dmg"'
need "с образа диска Bastion продолжает работать" ours
quit; hdiutil detach "$work/image" -force -quiet

run install update:install "$app"; until_ 40 ours; before=$(ours | head -1)
until_ 90 eval '[ "$(version)" = 9.9.9 ]'; until_ 30 eval '! kill -0 $before'
until_ 40 eval '[ "$(grep -c "GET /page" "$out/install-http.log")" -ge 2 ]'; sleep 4; shot
need "до обновления Bastion работал" [ -n "$before" ]
need "поставлена самая новая версия" [ "$(version)" = 9.9.9 ]
need "прежний Bastion закрылся" eval '! kill -0 $before 2>/dev/null'
need "новый Bastion один и запущен из «Программ»" [ "$(pgrep -f "^$app/Contents/MacOS/bastion" | wc -l | tr -d ' ')" = 1 ]
need "вкладка открылась снова" [ "$(grep -c "GET /page" "$out/install-http.log")" -ge 2 ]
need "подпись цела" codesign --verify --deep --strict "$app"
need "метки «из интернета» нет" eval '! xattr -r "$app" | grep -q quarantine'
need "прежняя версия отложена" [ -d "$stage/old" ]
need "образ отключён" eval '! mount | grep -q Bastion-update'
ls -la "$stage"; quit; kill $server

cp "$work"/install/*.log "$out/" 2>/dev/null
rm -rf "$app" "$stage"
exit $bad
