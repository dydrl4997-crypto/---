#!/usr/bin/env bash
set -euo pipefail
HERE=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)
NODE=/opt/node-v22.24.0-linux-x64/bin/node
DEST=/opt/dark-live-v108
test "$(git -C /root/engine rev-parse HEAD)" = "0ac20f766b22d0f8b6ead31859aa9445c39a99e3"
test "$("$NODE" -v)" = v22.24.0
systemctl is-active --quiet dark-web-unified.service
if systemctl is-active --quiet dark-repeat-check.service;then echo DARK_LIVE_WAIT_SCAN;exit 1;fi
test ! -e "$DEST"
for unit in dark-live-scan.service dark-live-scan.timer dark-live-web.service dark-live-swap.service;do test ! -e "/etc/systemd/system/$unit";done
"$NODE" --check "$HERE/speed-live.mjs"
"$NODE" "$HERE/test-live.mjs"
"$NODE" --input-type=module -e 'const {verifiedRuns}=await import(process.argv[2]);const r=await verifiedRuns();const f=r.find(x=>x.d.fullMarketCoverage);if(!f||f.d.asOf!==Date.parse("2026-12-31T15:00:00+09:00"))throw Error("15:00 FULL NOT VERIFIED");console.log("DARK_LIVE_BASELINE_PASS",f.d.scope)' check "$HERE/web2.mjs"
systemd-analyze calendar '2026-12-31 15:00:00 Asia/Seoul' >/dev/null
systemd-analyze calendar '*-*-* 06:45:00 Asia/Seoul' >/dev/null
systemd-analyze calendar '*-*-* 07..23:00,15,30,45:00 Asia/Seoul' >/dev/null
mapfile -t SWAPS < <(swapon --show=NAME,TYPE --noheadings --raw | awk '$2=="file"{print $1}')
test "${#SWAPS[@]}" = 1
SWAP=${SWAPS[0]}
[[ "$SWAP" =~ ^/[a-zA-Z0-9_./-]+$ ]]
test -f "$SWAP";test ! -L "$SWAP";test "$(stat -c '%a:%u' "$SWAP")" = '600:0'
SWAPON=$(command -v swapon);test -x "$SWAPON"
tmp=$(mktemp -d /opt/dark-live-stage.XXXXXX)
units=(dark-live-scan.service dark-live-scan.timer dark-live-web.service dark-live-swap.service)
rollback(){
 systemctl disable --now dark-live-scan.timer >/dev/null 2>&1 || true
 systemctl disable dark-live-web.service dark-live-swap.service >/dev/null 2>&1 || true
 for unit in "${units[@]}";do rm -f "/etc/systemd/system/$unit";done
 systemctl daemon-reload || true
 echo DARK_LIVE_SETUP_FAILED
}
trap rollback ERR
for f in web2.mjs unified.mjs unified.html unified.js speed-budget.mjs speed-live.mjs live.mjs test-live.mjs;do install -m 0644 "$HERE/$f" "$tmp/$f";done
mv "$tmp" "$DEST"
cat > /etc/systemd/system/dark-live-swap.service <<UNIT
[Unit]
Description=Restore existing Dark scanner swap at boot
ConditionPathExists=$SWAP
[Service]
Type=oneshot
RemainAfterExit=yes
ExecStart=$DEST/restore-swap.sh
[Install]
WantedBy=multi-user.target
UNIT
# Use a separate script with the validated absolute path and exact comparison.
cat > "$DEST/restore-swap.sh" <<SWAPEOF
#!/bin/sh
if awk -v p='$SWAP' '\$1==p{found=1} END{exit !found}' /proc/swaps; then exit 0; fi
exec '$SWAPON' '$SWAP'
SWAPEOF
chmod 700 "$DEST/restore-swap.sh"
cat > /etc/systemd/system/dark-live-scan.service <<UNIT
[Unit]
Description=Dark scanner recurring verified search
Wants=network-online.target dark-live-swap.service
After=network-online.target dark-live-swap.service
[Service]
Type=simple
WorkingDirectory=$DEST
ExecStart=$NODE $DEST/live.mjs
RuntimeMaxSec=15min
TimeoutStopSec=10s
KillMode=control-group
UNIT
cat > /etc/systemd/system/dark-live-scan.timer <<'UNIT'
[Unit]
Description=Dark scanner recurring KST schedule
[Timer]
OnCalendar=*-*-* 06:45:00 Asia/Seoul
OnCalendar=*-*-* 07..23:00,15,30,45:00 Asia/Seoul
AccuracySec=1s
Persistent=false
Unit=dark-live-scan.service
[Install]
WantedBy=timers.target
UNIT
cat > /etc/systemd/system/dark-live-web.service <<UNIT
[Unit]
Description=Dark unified dashboard after server restart
Wants=network-online.target
After=network-online.target
[Service]
Type=simple
WorkingDirectory=$DEST
ExecStart=$NODE $DEST/unified.mjs
Restart=on-failure
RestartSec=10s
[Install]
WantedBy=multi-user.target
UNIT
systemd-analyze verify /etc/systemd/system/dark-live-{scan.service,scan.timer,web.service,swap.service}
systemctl daemon-reload
systemctl enable dark-live-swap.service dark-live-web.service dark-live-scan.timer
systemctl start dark-live-swap.service
systemctl start dark-live-scan.timer
systemctl is-active dark-live-scan.timer
systemctl list-timers dark-live-scan.timer --no-pager
trap - ERR
echo DARK_LIVE_TIMER_REGISTERED
df -h / 
