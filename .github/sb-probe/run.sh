#!/bin/bash
set +e
swiftc -O .github/sb-probe/probe.swift -o "$RUNNER_TEMP/probe"
sudo tcpdump -l -n -k NP -i any 'port 53' > "$RUNNER_TEMP/dns.txt" 2>/dev/null &
sleep 1; S=$(date '+%Y-%m-%d %H:%M:%S')
say() { echo "== $(date '+%H:%M:%S') $1"; ps -axo pid,lstart,command | grep -i safebrows | grep -v grep; }
say "покой 60 с"; sleep 60
say "выключено"; "$RUNNER_TEMP/probe" off https://example.com/
say "выключено, второй сайт"; "$RUNNER_TEMP/probe" off https://www.wikipedia.org/
say "включено"; "$RUNNER_TEMP/probe" on https://example.org/
say "включено, второй сайт"; "$RUNNER_TEMP/probe" on https://www.python.org/
say "выключено"; "$RUNNER_TEMP/probe" off https://www.rust-lang.org/
say конец
grep -i safebrow "$RUNNER_TEMP/dns.txt" | cut -c1-220
echo ==== журнал
log show --start "$S" --info --debug --style compact --predicate '(process CONTAINS[c] "SafeBrowsing") OR (process == "probe" AND eventMessage CONTAINS[c] "safebrowsing") OR (process == "launchd" AND eventMessage CONTAINS[c] "SafeBrowsing")' | cut -c1-260 | head -200
