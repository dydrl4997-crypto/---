#!/usr/bin/env bash
set -euo pipefail
HERE=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)
NODE=/opt/node-v22.24.0-linux-x64/bin/node
test "$(git -C /root/engine rev-parse HEAD)" = "0ac20f766b22d0f8b6ead31859aa9445c39a99e3"
test "$("$NODE" -v)" = v22.24.0
systemctl is-active --quiet dark-web-track.service
if systemctl is-active --quiet dark-repeat-check.service || systemctl is-active --quiet dark-live-check-speed.service || systemctl is-active --quiet dark-live-check.service; then echo DARK_UNIFIED_WAIT_SCAN;exit 1;fi
"$NODE" --check "$HERE/unified.js"
"$NODE" "$HERE/test-repeat.mjs"
"$NODE" "$HERE/test-unified.mjs"
check(){
 local port=$1
 "$NODE" -e 'const p=process.argv[1],base="http://127.0.0.1:"+p;Promise.all([fetch(base+"/").then(r=>r.ok?r.text():Promise.reject()),fetch(base+"/api/unified").then(r=>r.ok?r.json():Promise.reject()),fetch(base+"/health").then(r=>r.ok?r.json():Promise.reject())]).then(([h,d,x])=>{if(!h.includes("통합 검색기")||!d.full||d.ordersEnabled!==false||d.alertsEnabled!==false||d.entryAllowed!==false||x.data!=="VERIFIED_RESULT")throw Error("HEALTH");console.log("DARK_UNIFIED_HTTP_PASS",d.full.scope,d.track?.scope??"WAITING")}).catch(()=>process.exit(1))' "$port"
}
systemd-run --unit=dark-web-unified-probe --setenv=DARK_WEB_PORT=18787 --working-directory="$HERE" "$NODE" "$HERE/unified.mjs"
trap 'systemctl stop dark-web-unified-probe.service || true' EXIT
ok=0
for i in {1..10};do if check 18787;then ok=1;break;fi;sleep 1;done
test "$ok" = 1
systemctl stop dark-web-unified-probe.service
trap - EXIT
if systemctl is-active --quiet dark-repeat-check.service || systemctl is-active --quiet dark-live-check-speed.service || systemctl is-active --quiet dark-live-check.service; then echo DARK_UNIFIED_WAIT_SCAN;exit 1;fi
rollback(){
 systemctl stop dark-web-unified.service || true
 systemd-run --unit=dark-web-track --working-directory="$HERE" "$NODE" "$HERE/web2.mjs"
 echo DARK_UNIFIED_ROLLBACK
}
systemctl stop dark-web-track.service
trap rollback EXIT
systemd-run --unit=dark-web-unified --working-directory="$HERE" "$NODE" "$HERE/unified.mjs"
ok=0
for i in {1..10};do if check 8787;then ok=1;break;fi;sleep 1;done
test "$ok" = 1
trap - EXIT
echo DARK_UNIFIED_LIVE_PASS
