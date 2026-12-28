#!/bin/bash
# Режим Tor на Mac с настоящей сетью Tor: сайт видит Tor, а мимо него не уходит ничего,
# даже запрос имени сайта у DNS. tor.sh <папка> <Bastion.app>
set -u
out=$1 app=$2; mkdir -p "$out"
export BASTION_PROFILE="$RUNNER_TEMP/profile-tor" BASTION_NO_STATS=1
mkdir -p "$BASTION_PROFILE"
echo '{"onboarded":true,"tor":true,"check_updates":false,"usage_stats":false,"adblock_updates":false,"discord":false}' > "$BASTION_PROFILE/settings.json"
bad=0; need() { if [ "$1" = 0 ]; then echo "ок: $2"; else echo "НЕ ТАК: $2"; bad=1; fi; }
sudo tcpdump -l -n -i any 'port 53' > "$out/dns.txt" 2> "$out/tcpdump.log" & sleep 2
"$app/Contents/MacOS/bastion" https://check.torproject.org/ > "$out/tor.log" 2>&1 & pid=$!
for _ in $(seq 60); do sleep 2; grep -qE 'Congratulations|not using Tor' "$BASTION_PROFILE/history.json" 2>/dev/null && break; done
sleep 4; screencapture -x "$out/1-check.png"
grep -q Congratulations "$BASTION_PROFILE/history.json"; need $? 'check.torproject.org видит Tor'
# Страница, которая старается выдать имена и адрес: предзапрос DNS, картинка, WebRTC.
cat > "$RUNNER_TEMP/leak.html" <<'HTML'
<!doctype html><meta charset=utf-8><title>wait</title>
<link rel=dns-prefetch href=//utechka1.example.com><link rel=preconnect href=https://utechka2.example.com>
<a href=https://utechka3.example.com/>ссылка</a><img src=https://utechka4.example.com/x.png>
<script>try{new WebSocket('wss://utechka5.example.com/')}catch(e){}
document.title='rtc '+typeof RTCPeerConnection+' '+typeof webkitRTCPeerConnection;document.write(document.title)</script>
HTML
"$app/Contents/MacOS/bastion" "$RUNNER_TEMP/leak.html" >> "$out/tor.log" 2>&1
sleep 12; screencapture -x "$out/2-leak.png"
lsof -nP -iTCP -iUDP > "$out/lsof.txt" 2>/dev/null
# Наружу соединены только tor и мосты.
grep -iE '^(bastion|com\.apple|WebKit)' "$out/lsof.txt" | grep -- '->' | grep -v -E '127\.0\.0\.1|\[::1\]' > "$out/direct.txt"
sudo pkill tcpdump; sleep 1
log show --last 4m --info --debug --style compact --predicate '(process CONTAINS[c] "SafeBrowsing") OR (eventMessage CONTAINS[c] "safebrowsing")' 2>/dev/null | cut -c1-400 | head -400 > "$out/safebrowsing.txt"
! grep -qiE 'utechka|torproject' "$out/dns.txt"; need $? "у DNS не спрашивали имена сайтов ($(grep -ciE 'utechka|torproject' "$out/dns.txt"))"
grep -iE 'utechka|torproject' "$out/dns.txt" | head -5
! grep -q 'safebrowsing' "$out/dns.txt"; need $? "адреса не проверялись на серверах Apple мимо Tor"
cat "$out/direct.txt"
kill $pid; sleep 22;  # tor смотрит, жив ли Bastion, раз в 15 секунд
 ! pgrep -f Resources/tor/tor; need $? 'tor закрылся вместе с браузером'
cp "$BASTION_PROFILE"/history.json "$BASTION_PROFILE"/*.log "$out/" 2>/dev/null
tail -30 "$out/tor.log"
exit $bad
