#!/usr/bin/env bash
# Защита от слежки на Linux без экрана (X11): страница www/spy.html снимает отпечаток и
# слушает мышь с клавиатурой; проверяем, что Bastion это заметил, а с подменой страница
# видит не настоящие значения. Страница сама сообщает, что увидела (/report в журнале).
# shield.sh <папка для снимков и журналов>
set -u
OUT=$1
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
BIN=$ROOT/target/debug/bastion
mkdir -p "$OUT"
export XDG_RUNTIME_DIR
XDG_RUNTIME_DIR=$(mktemp -d)
chmod 700 "$XDG_RUNTIME_DIR"
export NO_AT_BRIDGE=1 TZ=Europe/Moscow

Xvfb :98 -screen 0 1280x860x24 >"$OUT/xvfb.log" 2>&1 &
xvfb=$!
export DISPLAY=:98 GDK_BACKEND=x11
python3 "$ROOT/.github/linux-gui/spy.py" 8011 >"$OUT/http.log" 2>&1 &
http=$!
trap 'kill $xvfb $http 2>/dev/null' EXIT
sleep 1
PAGE=http://spy.localhost:8011/spy.html

run() { # имя, настройки защиты
  export BASTION_PROFILE
  BASTION_PROFILE=$(mktemp -d)
  echo "{\"onboarded\":true,\"check_updates\":false,\"usage_stats\":false,\"crash_reports\":false,\"adblock_updates\":false,\"discord\":false$2}" >"$BASTION_PROFILE/settings.json"
  # Правила WebKit действуют на страницы, открытые после того, как он их собрал: в новом
  # профиле это секунд десять, поэтому готовые переходят из запуска в запуск.
  [ -d "${ready:-}" ] && cp -r "$ready" "$BASTION_PROFILE/adblock"
  ready=$BASTION_PROFILE/adblock
  "$BIN" about:blank >"$OUT/$1.log" 2>&1 &
  local pid=$!
  for _ in $(seq 120); do grep -q "правила WebKit" "$OUT/$1.log" && break; sleep 0.5; done
  "$BIN" "$PAGE?$1" >/dev/null 2>&1
  for _ in $(seq 40); do grep -q "spy.html?$1" "$OUT/http.log" && break; sleep 0.5; done
  sleep 7
  import -window root "$OUT/$1.png"
  kill "$pid" 2>/dev/null
  sleep 1
  kill -9 "$pid" 2>/dev/null
}
run watch ''
run spoof ',"shield_timezone":"Asia/Tokyo","shield_canvas":"noise","shield_device":"custom","shield_cores":12,"shield_screen":"2560x1440","shield_language":"de-DE","shield_webrtc":true'
run off ',"shield":false'

python3 - "$OUT" <<'PY'
import json, re, sys, urllib.parse
out = sys.argv[1]
reports = [json.loads(urllib.parse.unquote(m)) for m in re.findall(r"GET /report\?(\S+) HTTP", open(f"{out}/http.log").read())]
if len(reports) != 3:
    sys.exit(f"отчётов {len(reports)}, а не 3")
watch, spoof, off = reports
for r in reports:
    print(json.dumps(r, ensure_ascii=False))
bad = []
def need(ok, what):
    if not ok:
        bad.append(what)
asks = ("gpc", "foreign", "posts")
need({k: v for k, v in watch.items() if k not in asks} == {k: v for k, v in off.items() if k not in asks}, "без подмены страница видит не то же, что без защиты")
need(watch["gpc"] == spoof["gpc"] == "true|1" and off["gpc"] == "|", "просьба не продавать данные")
# По http движок и сам не носит cookie между сайтами: видно только, что их нет с защитой.
need(watch["foreign"] == spoof["foreign"] == "", "чужие cookie")
need(off["posts"] == "/client-telemetry/beacon /client-telemetry/fetch /left/csp-report /save /unknown", "без защиты отчёты доходят")
need(watch["posts"] == "/save /unknown", f"телеметрия ушла: {watch['posts']}")
need(all("mine=1" in r["own"] for r in reports), "свои cookie")
need(watch["zone"] == "Europe/Moscow", "настоящий пояс")
need(spoof["zone"] == spoof["frame"] == "Asia/Tokyo" and spoof["offset"] == -540 and "GMT+0900" in spoof["date"], "пояс не подменён")
need(spoof["canvas"] != off["canvas"] and spoof["again"], "отпечаток картинки")
need(spoof["audio"] != off["audio"], "отпечаток звука")
need(spoof["cores"] == 12 and spoof["screen"].startswith("2560x1440x"), "свой компьютер")
need(spoof["lang"].startswith("de-DE") and spoof["accept"].startswith("de-DE"), "язык")
need(spoof["rtc"] == "undefined", "WebRTC")
need(all(r["native"] for r in reports), "подмена видна сайту")
log = open(f"{out}/watch.log").read()
for kind in ("actions", "replay", "canvas", "timezone", "audio", "device"):
    need(f'kind: "{kind}"' in log, f"не замечено: {kind}")
need('kind:' not in open(f"{out}/off.log").read(), "выключенная защита что-то замечает")
if bad:
    sys.exit("не прошло: " + ", ".join(bad))
print("защита от слежки: всё прошло")
PY
