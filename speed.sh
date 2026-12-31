#!/usr/bin/env bash
set -Eeuo pipefail
HERE=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)
ENGINE=/root/engine
NODE=/opt/node-v22.24.0-linux-x64/bin/node
cd "$ENGINE"
exec > >(tee /root/dark-speed-preflight.log) 2>&1
trap 'echo "DARK_PREFLIGHT_FAILED line=$LINENO"' ERR
test "$(git rev-parse HEAD)" = "0ac20f766b22d0f8b6ead31859aa9445c39a99e3"
test "$("$NODE" -v)" = v22.24.0
export PATH="/opt/node-v22.24.0-linux-x64/bin:$PATH"
echo '13475cbff8f9c6d94d9e1c5ecc661edeb9531b76979dcbb863590387f93a0152  .github/workflows/DARK-SYNC-r14-API-PILOT.zip' | sha256sum -c
for u in dark-test dark-test2 dark-test3 dark-live-check dark-live-check-speed; do
 if systemctl is-active --quiet "$u.service"; then echo "STOP: $u already active"; exit 1; fi
done
python3 dark-r14/verify-r14.py --verify-only
node operational/test-grade-approval.mjs
node operational/test-approved-five-v108.mjs
node operational/test-core-quality-v108.mjs
node operational/test-sensitive-research-queue.mjs
node operational/test-candidate-pass-v108.mjs
node operational/test-candidate-evidence-v108.mjs dark-r14/scanner
node operational/test-daily-v108-session.mjs
node operational/test-basic-discovery-v108.mjs
node operational/test-watch-retention-v108.mjs
node operational/test-daily-v108-recovery.mjs
node operational/test-daily-v108-collector.mjs dark-r14/scanner
node operational/test-gap-audit-v108.mjs dark-r14/scanner
node operational/test-v108-data-quality.mjs
python3 operational/test-current-v108-research.py dark-r14/scanner
python3 operational/test-dip-reclaim-research.py
"$NODE" --input-type=module -e 'const {enoughTimeForOptional:f}=await import(process.argv[1]);const a={now:200000,slot:0,baseMs:100000,calls:100,halt:false};if(!f(a)||f({...a,now:700000})||f({...a,halt:true})||f({...a,calls:2500})||f({...a,baseMs:NaN})||f({...a,baseMs:500000}))throw Error("BUDGET_TEST");console.log("DARK_SPEED_BUDGET_6_PASS")' "$HERE/speed-budget.mjs"
echo DARK_PREFLIGHT_PASS
# Isolated read-only, one-shot run. No Git push, no alerts, no timer or orders.
RUN=$(mktemp -d /root/dark-live-check.XXXXXX)
echo "DARK_TEST_OUTPUT $RUN/out"
systemd-run --unit=dark-live-check-speed --working-directory="$ENGINE" "$NODE" "$HERE/speed.mjs" "$ENGINE/dark-r14/scanner" "$RUN/out" "$RUN/prior" FULL_TEST
echo 'DARK_TEST_STARTED; check: journalctl -u dark-live-check-speed -n 30 --no-pager'
