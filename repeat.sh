#!/usr/bin/env bash
set -euo pipefail
HERE=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)
NODE=/opt/node-v22.24.0-linux-x64/bin/node
test "$(git -C /root/engine rev-parse HEAD)" = "0ac20f766b22d0f8b6ead31859aa9445c39a99e3"
test "$("$NODE" -v)" = v22.24.0
[[ "$HERE" =~ ^/[a-zA-Z0-9_./-]+$ ]]
"$NODE" "$HERE/test-repeat.mjs"
"$NODE" --input-type=module -e 'const {verifiedRuns}=await import(process.argv[2]);const r=await verifiedRuns();if(!r.some(x=>x.d.fullMarketCoverage))throw Error("NO_VERIFIED_BASELINE");console.log("DARK_REPEAT_BASELINE_PASS")' check "$HERE/web2.mjs"
if ! systemctl is-active --quiet dark-web-track.service; then
 systemctl stop dark-web-check.service
 if ! systemd-run --unit=dark-web-track --working-directory="$HERE" "$NODE" "$HERE/web2.mjs"; then
  bash "$HERE/web.sh"; exit 1
 fi
fi
ok=0
for i in {1..8}; do
 if "$NODE" -e 'Promise.all(["/health","/daily-track"].map(p=>fetch("http://127.0.0.1:8787"+p).then(r=>{if(!r.ok)throw Error(r.status);return r.text()}))).then(([h,p])=>{if(JSON.parse(h).data!=="VERIFIED_RESULT"||!p.includes("daily-track"))throw Error("WEB");console.log("DARK_REPEAT_WEB_PASS");console.log(h)}).catch(()=>process.exit(1))'; then ok=1; break; fi
 sleep 1
done
if [[ "$ok" != 1 ]]; then
 systemctl stop dark-web-track.service || true
 bash "$HERE/web.sh"; exit 1
fi
for t in 14:30:00 14:45:00 15:00:00; do systemd-analyze calendar "2026-12-31 $t Asia/Seoul" >/dev/null; done
cat > /run/systemd/system/dark-repeat-check.service <<UNIT
[Unit]
Description=Dark isolated scanner repeat trial
[Service]
Type=simple
WorkingDirectory=$HERE
ExecStart=$NODE $HERE/repeat.mjs
RuntimeMaxSec=15min
UNIT
cat > /run/systemd/system/dark-repeat-check.timer <<'UNIT'
[Unit]
Description=Dark isolated scanner three-slot trial
[Timer]
OnCalendar=2026-12-31 14:30:00 Asia/Seoul
OnCalendar=2026-12-31 14:45:00 Asia/Seoul
OnCalendar=2026-12-31 15:00:00 Asia/Seoul
AccuracySec=1s
Persistent=false
Unit=dark-repeat-check.service
UNIT
systemctl daemon-reload
systemctl start dark-repeat-check.timer
systemctl is-active dark-repeat-check.timer
systemctl list-timers dark-repeat-check.timer --no-pager
echo DARK_REPEAT_TIMER_REGISTERED
