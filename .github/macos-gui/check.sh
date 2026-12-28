#!/bin/bash
# Черновая проверка: Bastion открывает страницу, снимки экрана — в $1.
out=$1; mkdir -p "$out"
sw_vers | tee "$out/system.txt"
export BASTION_PROFILE="$RUNNER_TEMP/profile"
target/debug/bastion "https://example.com" > "$out/bastion.log" 2>&1 &
pid=$!
for i in 5 15 30; do sleep 8; screencapture -x "$out/start-$i.png" 2>&1 | tee -a "$out/shot.log"; done
ps aux | grep -i -e bastion -e webkit | grep -v grep > "$out/ps.txt"
kill $pid; sleep 2
cp "$BASTION_PROFILE"/*.log "$out/" 2>/dev/null
ls -R "$BASTION_PROFILE" > "$out/profile.txt"
true
