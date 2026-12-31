#!/usr/bin/env bash
# Stage/test candidate without stopping services. Activation requires explicit follow-up.
set -euo pipefail
HERE=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)
NODE=/opt/node-v22.24.0-linux-x64/bin/node
ENGINE=/root/engine
OLD=/opt/dark-live-v108
NEW=/opt/dark-resource-v108-r1
DROP=/etc/systemd/system/dark-live-scan.service.d/90-dark-resource.conf
guard(){
 test "$(id -u)" = 0
 test "$(git -C "$ENGINE" rev-parse HEAD)" = 0ac20f766b22d0f8b6ead31859aa9445c39a99e3
 test "$("$NODE" -v)" = v22.24.0
 systemctl is-active --quiet dark-live-scan.timer
 for s in dark-live-scan dark-repeat-check dark-live-check dark-live-check-speed dark-test dark-test2 dark-test3;do
  if systemctl is-active --quiet "$s.service";then echo DARK_RESOURCE_WAIT_SCAN;exit 1;fi
 done
 local remain=$((900-$(date +%s)%900))
 if ((remain<180));then echo DARK_RESOURCE_WAIT_NEXT_SLOT;exit 1;fi
 test "$(awk '/^MemAvailable:/{print $2}' /proc/meminfo)" -ge 300000
 test "$(df -Pk /opt | awk 'END{print $4}')" -ge 1048576
 printf '%s  %s\n' \
  06f99066a45e2e14e8d551707346a67cf349d79a3b0f398beef3b4c9d07ee5ea "$OLD/live.mjs" \
  f26fbaf564f4e804183dbe37ba99aeba1a4df1c88158188f5fa6d60d2a620787 "$OLD/web2.mjs" \
  fa72ab78e66e133b97541e0123dca48a7f6d1ef36cb6873f09e7ea3c5614d80b "$OLD/speed-budget.mjs" \
  fccfbbbd704de7e19890ca07158220991a99efcb4c83351f66cecffd00d321e7 "$OLD/speed-live.mjs" | sha256sum -c
}
case "${1:-test}" in
 test)
  guard
  test ! -e "$NEW"; test ! -e "$DROP"
  d=$(mktemp -d /opt/dark-resource-stage.XXXXXX)
  trap 'rm -rf -- "$d"' EXIT
  files=(resource-integration.mjs resource-cache.mjs test-resource-cache.mjs test-resource-integration.mjs partition-spool.mjs partition-shadow.py dedup-shadow.mjs resource-deploy.sh)
  for f in "${files[@]}";do install -m 0644 "$HERE/$f" "$d/$f";done
  install -m 0644 "$HERE/resource-speed-live.mjs" "$d/speed-live.mjs"
  for f in live.mjs web2.mjs speed-budget.mjs;do install -m 0644 "$OLD/$f" "$d/$f";done
  for f in "$d"/*.mjs;do "$NODE" --check "$f";done
  # Bounded offline tests. No actual exchange queries, no active report writes.
  systemd-run --wait --pipe --collect --quiet -p MemoryMax=650M -p MemorySwapMax=512M -p RuntimeMaxSec=125s \
   "$NODE" "$d/test-resource-integration.mjs" "$ENGINE/dark-r14/scanner" "$ENGINE/operational" 60,61
  "$NODE" "$d/test-resource-cache.mjs"
  guard
  (cd "$d"; sha256sum *.mjs *.py *.sh > READY.sha256)
  mv "$d" "$NEW"
  trap - EXIT
  echo DARK_RESOURCE_SERVER_STAGE_PASS
  systemctl list-timers dark-live-scan.timer --no-pager
  ;;
 activate)
  guard
  test -d "$NEW";test ! -e "$DROP"
  (cd "$NEW";sha256sum -c READY.sha256)
  # Existing timer and old installation remain intact. New route only next scheduled scan.
  systemctl show -p ExecStart --value dark-live-scan.service | grep -F "$OLD/live.mjs" >/dev/null
  install -d -m 0755 "$(dirname "$DROP")"
  d=$(mktemp "$(dirname "$DROP")/.resource.XXXXXX")
  trap 'rm -f -- "$d"' EXIT
  cat > "$d" <<UNIT
[Service]
WorkingDirectory=$NEW
ExecStart=
ExecStart=$NODE $NEW/live.mjs
Environment=DARK_RESOURCE_INCREMENTAL=0
UNIT
  chmod 0644 "$d"
  mv "$d" "$DROP"
  if ! systemctl daemon-reload || ! systemctl show -p ExecStart --value dark-live-scan.service | grep -F "$NEW/live.mjs" >/dev/null;then
   rm -f -- "$DROP";systemctl daemon-reload;echo DARK_RESOURCE_ACTIVATE_FAILED;exit 1
  fi
  trap - EXIT
  echo DARK_RESOURCE_ROUTE_REGISTERED
  systemctl list-timers dark-live-scan.timer --no-pager
  ;;
 rollback)
  guard
  test -f "$DROP"
  grep -Fx "ExecStart=$NODE $NEW/live.mjs" "$DROP" >/dev/null
  mv "$DROP" "$NEW/rollback-$(date +%s).conf"
  systemctl daemon-reload
  systemctl show -p ExecStart --value dark-live-scan.service | grep -F "$OLD/live.mjs" >/dev/null
  echo DARK_RESOURCE_ROLLBACK_PASS
  ;;
 *) echo "usage: bash resource-deploy.sh test|activate|rollback"; exit 2;;
esac
