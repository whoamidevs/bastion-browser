#!/bin/bash
# Замер на Mac: запуск, пробуждение вкладок, процессор в покое, память; рядом Safari.
# speed.sh <папка для итогов> <Bastion.app с метками из mark.py>
set -u
out=$1 app=$2; mkdir -p "$out"
export BASTION_PROFILE="$RUNNER_TEMP/profile-speed" BASTION_NO_STATS=1 BASTION_NO_HANDOFF=1
rm -rf "$BASTION_PROFILE"; mkdir -p "$BASTION_PROFILE"
echo '{"onboarded":true,"check_updates":false,"usage_stats":false,"adblock_updates":false,"discord":false}' > "$BASTION_PROFILE/settings.json"
[ -x "$RUNNER_TEMP/drive" ] || swiftc -O .github/macos-gui/drive.swift -o "$RUNNER_TEMP/drive"
python3 -m http.server 8130 --bind 127.0.0.1 --directory "$RUNNER_TEMP/pages" > /dev/null 2>&1 & http=$!
U=(); for i in 1 2 3 4 5 6 7 8 9 10; do U+=("http://127.0.0.1:8130/p$i.html"); done
d() { "$RUNNER_TEMP/drive" "$pid" "$@"; }
now() { python3 -c 'import time;print(int(time.time()*1000))'; }
start() { t0=$(now); "$app/Contents/MacOS/bastion" "$@" > /dev/null 2> "$out/run-$n.err" & pid=$!; }
quit() { d key 12 cmd; for _ in $(seq 40); do kill -0 "$pid" 2>/dev/null || return; sleep 0.25; done; echo "не закрылся"; kill -9 "$pid"; }
procs() { ps -axo pid=,cputime=,command= | grep -E "$1" | grep -v grep; }
OURS='MacOS/bastion|com\.apple\.WebKit'
# Память (как в «Мониторинге системы»), МБ, по процессам и всего.
mem() { top -l 1 -stats pid,mem,idlew,command > "$out/top.txt" 2>/dev/null
  procs "$2" | awk '{print $1}' > "$out/pids"
  python3 - "$out/pids" "$out/top.txt" "$1" <<'P'
import re, sys
pids = set(open(sys.argv[1]).read().split()); total = 0; rows = []
for line in open(sys.argv[2]):
    f = line.split()
    if f and f[0] in pids:
        m = re.match(r'([\d.]+)([KMGB])', f[1]); v = float(m[1]) * {'B': 1e-6, 'K': 1e-3, 'M': 1, 'G': 1024}[m[2]]
        total += v; rows.append(f'{" ".join(f[3:])}:{v:.0f}')
print(f'ПАМЯТЬ {sys.argv[3]}: {total:.0f} МБ, процессов {len(rows)} | {" ".join(rows)}')
P
}
# Процессор за 30 с в покое, мс на секунду, по процессам.
cpu() { procs "$2" > "$out/a"; sleep 30; procs "$2" > "$out/b"
  python3 - "$out/a" "$out/b" "$1" <<'P'
import sys
def read(p):
    out = {}
    for line in open(p):
        pid, t, cmd = line.split(None, 2); s = 0
        for part in t.replace('-', ':').split(':'): s = s * 60 + float(part)
        out[pid] = (s, cmd.strip().split('/')[-1].split()[0])
    return out
a, b = read(sys.argv[1]), read(sys.argv[2])
d = {p: (b[p][0] - a[p][0]) / 30 * 1000 for p in b if p in a}
print(f'ПРОЦЕССОР {sys.argv[3]}: {sum(d.values()):.1f} мс/с | ' + ' '.join(f'{b[p][1]}:{v:.1f}' for p, v in d.items()))
P
}
{
sysctl -n machdep.cpu.brand_string; sw_vers -productVersion
n=first; start "${U[@]}"; sleep 45; screencapture -x "$out/first.png"; quit
echo "== запуски"
for n in 1 2 3 4 5 6 7; do start; sleep 9; quit; sleep 1; done
grep -H ЗАМЕР "$out"/run-first.err "$out"/run-[0-9].err | sed "s|$out/||"
grep -h "блокировка" "$out"/run-first.err "$out"/run-1.err
n=sample; "$app/Contents/MacOS/bastion" > /dev/null 2> "$out/run-sample.err" & pid=$!; sample $pid 3 1 -file "$out/sample-start.txt" > /dev/null 2>&1; sleep 6; quit
echo "== покой и память"
n=idle; start; sleep 12
for _ in 1 2 3 4 5 6 7 8 9; do d key 48 ctrl; sleep 3; done
grep ЗАМЕР "$out/run-idle.err" | grep wake
sleep 60; mem "Bastion 1 мин" "$OURS"; screencapture -x "$out/idle.png"
cpu "Bastion, 10 вкладок" "$OURS"
sample $pid 5 5 -file "$out/sample-idle.txt" > /dev/null 2>&1
ui=$(procs 'WebKit.WebContent' | head -1 | awk '{print $1}'); sudo sample "$ui" 5 5 -file "$out/sample-ui.txt" > /dev/null 2>&1
d key 17 cmd; sleep 8; screencapture -x "$out/newtab.png"; cpu "Bastion, новая вкладка" "$OURS"
osascript -e 'tell application "Finder" to activate' > /dev/null 2>&1
d key 4 cmd; sleep 3; cpu "Bastion, окно скрыто" "$OURS"
sleep 240; mem "Bastion 7 мин" "$OURS"
kill $pid; sleep 3; kill -9 $pid 2>/dev/null
SAF='Safari.app/Contents/MacOS/Safari|com\.apple\.WebKit|SafariPlatformSupport|com\.apple\.Safari'
open -a Safari; sleep 6; for u in "${U[@]}"; do open -a Safari "$u"; sleep 3; done
sleep 60; mem "Safari 1 мин" "$SAF"; screencapture -x "$out/safari.png"; cpu "Safari, 10 вкладок" "$SAF"
sleep 330; mem "Safari 7 мин" "$SAF"
pkill -x Safari; kill $http
} 2>&1 | tee "$out/itog.txt"
