#!/bin/bash
# Bastion на настоящем Mac: настоящее окно, мышь и клавиатура; снимки и журналы — в $1.
# check.sh <папка> <Bastion.app>
set -u
out=$1 app=$2
here=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$out"
{ sw_vers; uname -m; system_profiler SPDisplaysDataType | grep -i resol; } | tee "$out/system.txt"
swiftc -O -o "$RUNNER_TEMP/drive" "$here/drive.swift" || exit 1
python3 "$here/server.py" 8123 > "$out/http.log" 2>&1 &
http=$!
export BASTION_PROFILE="$RUNNER_TEMP/profile" BASTION_NO_STATS=1
mkdir -p "$BASTION_PROFILE"
echo '{"onboarded":true,"check_updates":false,"usage_stats":false,"crash_reports":false,"adblock_updates":false,"discord":false}' > "$BASTION_PROFILE/settings.json"
sleep 1
S=http://localhost:8123

# Через open, как двойным щелчком: тогда система считает процессы WebKit принадлежащими Bastion.
n=0
start() { open -n -a "$app" --env "BASTION_PROFILE=$BASTION_PROFILE" --env BASTION_NO_STATS=1 --env BASTION_NO_HANDOFF=1 \
    --stdout "$out/bastion-$n.log" --stderr "$out/bastion-$n.err" --args "$@"
  for _ in 1 2 3 4 5 6 7 8 9 10; do pid=$(pgrep -n -f Bastion.app/Contents/MacOS/bastion) && break; sleep 0.5; done; }
d() { "$RUNNER_TEMP/drive" $pid "$@"; }
shot() { n=$((n+1)); screencapture -x "$out/$(printf %02d $n)-$1.png"; echo "--- $1 $(date +%X)" >> "$out/http.log"; { echo "--- $1"; d win; } >> "$out/windows.txt"
  kill -0 $pid 2>/dev/null || { echo "!!! Bastion закрылся к шагу $1"; } | tee -a "$out/fail.txt"
  kill -0 $pid 2>/dev/null || { start; sleep 6; }; }
go() { d key 37 cmd; sleep 0.5; d type "$1"; sleep 0.3; d key 36; sleep "${2:-2.5}"; }  # Cmd+L, адрес, Enter
mid() { d click 700 450 "$@"; sleep "${W:-2}"; }

# Виртуальный Intel с macOS 26 на GitHub такой медленный, что системные переходы (полный экран,
# вопрос сайта) не заканчиваются и забирают клавиши. Там — только шаги без мыши и клавиатуры.
if [ "$(uname -m)$(sw_vers -productVersion | cut -d. -f1)" != x86_6426 ]; then
start "$S/"; sleep 12; shot start
d key 17 cmd; sleep 2.5; shot newtab
go "localhost:8123/popup"; mid; shot popup
d key 13 cmd; sleep 1; shot popup-closed
go "localhost:8123/blank"; mid; shot blank
go "localhost:8123/blank"; mid cmd; shot cmd-click
go "localhost:8123/dl"; W=4 mid; shot download; ls -la ~/Downloads > "$out/downloads.txt"; xattr -l ~/Downloads/proba.bin >> "$out/downloads.txt" 2>&1
go "localhost:8123/dialog"; mid; shot dialog; d key 36; sleep 1.5; shot dialog-answered
go "localhost:8123/ads" 6; shot ads
go "localhost:8123/full"; W=4 mid; shot element-fullscreen; d key 53; sleep 3; shot element-fullscreen-off
go "localhost:8123/form"; d type user1; d key 48; d type secret1; d key 36; sleep 3; shot password
go "localhost:8123/sound"; W=3 mid; shot sound
go "localhost:8123/"; d click 500 300 right; sleep 7; shot page-menu; d key 53; sleep 1; d click 500 300; sleep 1
d click 500 300 right; sleep 2; shot page-menu-again; d key 53; sleep 1; d click 500 300
go "localhost:8123/blank"; d click 960 495 right; sleep 2; shot link-menu; d key 53; sleep 1
d key 3 cmd; sleep 1; d type Ссылка; sleep 1; shot find; d key 53; sleep 0.5
d key 43 cmd; sleep 2.5; shot settings; d key 53; sleep 1
d key 0 cmd,shift; sleep 1.5; shot quick-search; d key 53; sleep 0.7
d key 53 shift; sleep 4; shot task-manager; d key 13 cmd; sleep 0.7
d key 40 cmd; sleep 5; shot ai; d key 40 cmd; sleep 1
d key 24 cmd; d key 24 cmd; sleep 1; shot zoom; d key 29 cmd
d key 3 cmd,ctrl; sleep 4; shot window-fullscreen; d key 3 cmd,ctrl; sleep 4; shot window-fullscreen-off
d key 45 cmd,shift; sleep 4; shot incognito; go "localhost:8123/"; shot incognito-page; d key 13 cmd; sleep 1.5
go "www.apple.com" 9; shot apple
go "www.youtube.com" 9; shot youtube
go "localhost:8123/nothing" 1; go "localhost:8129/" 5; shot error-refused
go "no-such-host.invalid" 4; shot error
ps -axo pid,ppid,rss,command | grep -i -e bastion -e webkit | grep -v grep > "$out/ps.txt"
ls -R "$BASTION_PROFILE" > "$out/profile.txt"
d key 12 cmd; sleep 4
if kill -0 $pid 2>/dev/null; then echo "!!! не закрылся по Cmd+Q" | tee -a "$out/fail.txt"; kill $pid; sleep 1; fi
# Второй запуск: вкладки и cookies на месте.
start; sleep 9; shot restored
go "localhost:8123/" 3; shot restored-cookie
d key 12 cmd; sleep 3; kill -9 $pid 2>/dev/null
fi
# Другие расположения панели — каждое в своём профиле.
look() { BASTION_PROFILE="$RUNNER_TEMP/look-$1"; mkdir -p "$BASTION_PROFILE"
  echo "{\"onboarded\":true,\"check_updates\":false,\"usage_stats\":false,\"adblock_updates\":false,\"discord\":false,\"appearance\":{$2}}" > "$BASTION_PROFILE/settings.json"
  start "$S/tz"; sleep 7; shot "look-$1"; kill $pid; sleep 1; kill -9 $pid 2>/dev/null; }
look two '"layout":"two","mode":"light"'
look side '"layout":"side"'
look bottom '"layout":"one","barPos":"bottom"'
# Своя страница ошибки: «Не удалось подключиться» (после повторов) и «Сайт не найден».
error() { BASTION_PROFILE="$RUNNER_TEMP/error-$1"; mkdir -p "$BASTION_PROFILE"; cp "$RUNNER_TEMP/look-two/settings.json" "$BASTION_PROFILE/"
  k=$n; start "$2"; sleep 15; shot "error-page-$1"; kill $pid; sleep 1; kill -9 $pid 2>/dev/null
  grep -qh "страница не открылась: $1" "$out/bastion-$k".{err,log} || echo "!!! нет страницы ошибки $1" | tee -a "$out/fail.txt"; }
error Offline "http://localhost:8129/"
error Dns "https://no-such-host.invalid/"
# «Сайт не работает», ровный размер страницы и «Забывать сайт после закрытия»: сайты —
# .github/linux-gui/trouble.py, что они узнали, видно в их журнале.
# Память — на именах с настоящей зоной: сайт из зоны, которой нет в списке зон (localhost, lan),
# WebKit на Mac в данных сайтов не показывает, и стереть его нечем.
for name in good.localhost blank.localhost refused.localhost cookie.example.com keep.example.org; do echo "127.0.0.1 $name"; done | sudo tee -a /etc/hosts > /dev/null
python3 "$here/../linux-gui/trouble.py" 8012 > "$out/trouble.log" 2>&1 &
trouble=$!
BASTION_PROFILE="$RUNNER_TEMP/trouble"; mkdir -p "$BASTION_PROFILE"
echo '{"onboarded":true,"check_updates":false,"usage_stats":false,"crash_reports":false,"adblock_updates":false,"discord":false,"shield_window":"even","shield_trail":"day","shield_forget":true,"shield_remember":["example.org"]}' > "$BASTION_PROFILE/settings.json"
trouble_log="$out/bastion-$n"
start "http://good.localhost:8012/"; sleep 8
said() { grep -q -h "$1" "$trouble_log".{err,log}; }
need() { local what=$1; shift; if "$@"; then echo "ok $what"; else echo "!!! $what" | tee -a "$out/fail.txt"; fi; }
for _ in $(seq 90); do said "правила WebKit \(прочитаны\|скомпилированы\)" && break; sleep 1; done
go "http://blank.localhost:8012/" 14; shot trouble-blank; need "пустая страница замечена" said "взгляд 1: Some(Blank)"
go "http://refused.localhost:8012/" 14; shot trouble-refused; need "отказ замечен" said "взгляд 1: Some(Refused)"
for site in cookie.example.com keep.example.org; do d key 17 cmd; sleep 2; go "http://$site:8012/" 4; shot "even-${site%%.*}"; d key 13 cmd; sleep 1; done
sleep 32
for site in cookie.example.com keep.example.org; do d key 17 cmd; sleep 2; go "http://$site:8012/" 4; done
grep tell "$out/trouble.log"
last() { grep "^$1 /tell" "$out/trouble.log" | tail -1 | grep -q "$2"; }
need "закрытый сайт забыт" last cookie "cookie=&store=&"
need "сайт из «Не забывать» помнит" last keep "me%3D1.*store=1"
need "сайт открывали два раза" [ "$(grep -c '^cookie /tell' "$out/trouble.log")" = 2 ]
need "ровный размер" last cookie "size=[0-9]*00x[0-9]*00"
kill $pid $trouble; sleep 1; kill -9 $pid 2>/dev/null
# Первый запуск: приветствие.
BASTION_PROFILE="$RUNNER_TEMP/first"; mkdir -p "$BASTION_PROFILE"; start; sleep 8; shot first-run; kill $pid
BASTION_PROFILE="$RUNNER_TEMP/profile"
kill $http
cp "$BASTION_PROFILE"/*.log "$BASTION_PROFILE"/settings.json "$out/" 2>/dev/null
mkdir -p "$out/crashes"; cp ~/Library/Logs/DiagnosticReports/*astion* "$out/crashes/" 2>/dev/null
ls "$out"/crashes/*.ips > /dev/null 2>&1 && python3 "$here/crash.py" "$out"/crashes/*.ips
cat "$out/http.log"; echo ===; tail -n 40 "$out"/bastion-*; echo ===; cat "$out/fail.txt" 2>/dev/null
[ ! -s "$out/fail.txt" ]
