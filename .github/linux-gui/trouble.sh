#!/usr/bin/env bash
# Подсказка «Сайт не работает», «Забывать сайт после закрытия» и ровный размер страницы на
# Linux без экрана (X11). trouble.sh <папка для снимков и журналов>
set -u
OUT=$1
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
BIN=$ROOT/target/debug/bastion
mkdir -p "$OUT"
export XDG_RUNTIME_DIR
XDG_RUNTIME_DIR=$(mktemp -d)
chmod 700 "$XDG_RUNTIME_DIR"
export NO_AT_BRIDGE=1

Xvfb :97 -screen 0 1280x860x24 >"$OUT/xvfb.log" 2>&1 &
xvfb=$!
export DISPLAY=:97 GDK_BACKEND=x11
python3 "$ROOT/.github/linux-gui/trouble.py" 8012 >"$OUT/http.log" 2>&1 &
http=$!
trap 'kill $xvfb $http 2>/dev/null' EXIT
sleep 1

export BASTION_PROFILE
BASTION_PROFILE=$(mktemp -d)
bad=0
need() { # что проверяем, команда
  local what=$1
  shift
  if "$@"; then echo "ok   $what"; else echo "FAIL $what"; bad=1; fi
}
wait_for() { # файл, строка, секунд
  for _ in $(seq $(($3 * 2))); do grep -q -- "$2" "$1" && return 0; sleep 0.5; done
  return 1
}
shot() { import -window root "$OUT/$1.png"; }
start() { # настройки
  echo "{\"onboarded\":true,\"check_updates\":false,\"usage_stats\":false,\"crash_reports\":false,\"adblock_updates\":false,\"discord\":false$1}" >"$BASTION_PROFILE/settings.json"
  : >"$OUT/app.log"
  "$BIN" about:blank >"$OUT/app.log" 2>&1 &
  app=$!
  wait_for "$OUT/app.log" "правила WebKit" 60
  sleep 3 # интерфейс встаёт на место
}
stop() {
  kill "$app" 2>/dev/null
  for _ in 1 2 3 4 5 6; do kill -0 "$app" 2>/dev/null || return; sleep 0.5; done
  kill -9 "$app" 2>/dev/null
}
visit() { "$BIN" "http://$1.localhost:8012/" >/dev/null 2>&1; }
click() { xdotool mousemove "$1" "$2" click 1; }

start ''
visit good
need "обычная страница: подсказки нет" wait_for "$OUT/app.log" "взгляд 1: None" 20
visit blank
need "пустая страница замечена" wait_for "$OUT/app.log" "взгляд 1: Some(Blank)" 25
sleep 1
shot blank
need "без скрипта пусто" sh -c "! grep -q 'blank /ad_header.js' '$OUT/http.log'"
# Кнопка «Открыть без блокировки рекламы», потом «Да, оставить».
click 865 132
need "открылась без блокировщика" wait_for "$OUT/http.log" "blank /ad_header.js" 10
sleep 5
shot fixed
click 985 112
sleep 2
shot kept
need "сайт в исключениях блокировщика" grep -q '"blank.localhost"' "$BASTION_PROFILE/settings.json"
visit refused
need "не пускает: замечено" wait_for "$OUT/app.log" "Some(Refused)" 25
sleep 7
shot refused
visit down
need "сайт лежит: замечено" wait_for "$OUT/app.log" "Some(Down)" 25
sleep 7
shot down
stop

# Ровный размер страницы и память сайтов: сайт из «Не забывать» помнит, остальные нет.
start ',"shield_window":"even","shield_trail":"day","shield_forget":true,"shield_remember":["keep.localhost"]'
for site in cookie keep; do
  visit "$site"
  wait_for "$OUT/http.log" "$site /tell?cookie=&store=&size=" 10
  sleep 2
done
shot even
size=$(grep -o 'cookie /tell.*size=[0-9x]*' "$OUT/http.log" | sed 's/.*size=//')
need "ровный размер: $size" test $((${size%x*} % 200 + ${size#*x} % 100)) = 0
# Клавиши доходят до страницы после щелчка в ней.
for _ in 1 2; do
  click 420 400
  sleep 1
  xdotool key ctrl+w
  sleep 1
done
shot closed
sleep 32
for site in cookie keep; do visit "$site"; sleep 3; done
sed -n 's/ \/tell/ /p' "$OUT/http.log" | tail -2
need "забыт" sh -c "grep 'cookie /tell' '$OUT/http.log' | tail -1 | grep -q 'cookie=&store=&'"
need "два раза открыт" test "$(grep -c 'cookie /tell' "$OUT/http.log")" = 2
need "не забыт" sh -c "grep 'keep /tell' '$OUT/http.log' | tail -1 | grep -q 'me%3D1.*store=1'"
stop

exit $bad
