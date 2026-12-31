#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")"
HERE=$(pwd -P)
NODE=/opt/node-v22.24.0-linux-x64/bin/node
test "$(git -C /root/engine rev-parse HEAD)" = "0ac20f766b22d0f8b6ead31859aa9445c39a99e3"
test "$("$NODE" -v)" = v22.24.0
if ! systemctl is-active --quiet dark-web-check.service; then
 systemd-run --unit=dark-web-check --working-directory="$HERE" "$NODE" "$HERE/web.mjs"
fi
for i in {1..10}; do
 if "$NODE" -e 'Promise.all(["/health","/","/daily.js"].map(p=>fetch("http://127.0.0.1:8787"+p).then(async r=>{if(!r.ok)throw Error(r.status);return r.text()}))).then(([health,html,js])=>{if(!html.includes("/daily.js")||!js.includes("asOf"))throw Error("UI");console.log("DARK_WEB_HTTP_PASS");console.log(health)}).catch(()=>process.exit(1))'; then exit 0; fi
 sleep 1
done
echo DARK_WEB_START_UNVERIFIED
exit 1
