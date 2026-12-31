#!/usr/bin/env bash
# Final 492-market comparison against the staged release. No live API or unit changes.
set -euo pipefail
HERE=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)
NODE=/opt/node-v22.24.0-linux-x64/bin/node
ENGINE=/root/engine
STAGE=/opt/dark-resource-v108-r1
test "$(id -u)" = 0
test "$(git -C "$ENGINE" rev-parse HEAD)" = 0ac20f766b22d0f8b6ead31859aa9445c39a99e3
test "$("$NODE" -v)" = v22.24.0
test ! -e /etc/systemd/system/dark-live-scan.service.d/90-dark-resource.conf
(cd "$STAGE";sha256sum -c READY.sha256)
guard(){
 local reserve=$1 remain
 systemctl is-active --quiet dark-live-scan.timer
 for s in dark-live-scan dark-repeat-check dark-live-check dark-live-check-speed dark-test dark-test2 dark-test3;do
  if systemctl is-active --quiet "$s.service";then echo DARK_RESOURCE_WAIT_SCAN;exit 1;fi
 done
 remain=$((900-$(date +%s)%900))
 if ((remain<reserve));then echo DARK_RESOURCE_WAIT_NEXT_SLOT;exit 1;fi
 if (( $(awk '/^MemAvailable:/{print $2}' /proc/meminfo) < 300000 ));then echo DARK_RESOURCE_MEMORY_GUARD;exit 1;fi
 if (( $(awk '/^SwapFree:/{print $2}' /proc/meminfo) < 524288 ));then echo DARK_RESOURCE_SWAP_GUARD;exit 1;fi
 if (( $(df -Pk /tmp | awk 'END{print $4}') < 1048576 ));then echo DARK_RESOURCE_DISK_GUARD;exit 1;fi
}
guard 280
log=$(mktemp "$STAGE/full-benchmark.XXXXXX.log")
chmod 600 "$log"
echo "DARK_RESOURCE_LOG $log"
for mode in baseline optimized;do
 guard 140
 systemd-run --wait --pipe --collect --quiet -p MemoryMax=650M -p MemorySwapMax=512M -p RuntimeMaxSec=115s \
  "$NODE" "$HERE/resource-server-bench.mjs" "$ENGINE/dark-r14/scanner" "$ENGINE/operational" "$STAGE" "$mode" 2>&1 | tee -a "$log"
done
python3 - "$log" <<'PY' | tee -a "$log"
import json,sys
p='DARK_RESOURCE_FULL_BENCH '
with open(sys.argv[1]) as f:
    rows=[json.loads(s[len(p):]) for s in f if s.startswith(p)]
assert len(rows)==2 and [r['mode'] for r in rows]==['baseline','optimized']
a,b=rows
assert a['scope']==b['scope']==492 and a['sha256']==b['sha256'] and a['counts']==b['counts'] and a['calls']==b['calls']
assert a['oom']==b['oom']==0 and a['oomKill']==b['oomKill']==0,'CGROUP_OOM_OR_UNAVAILABLE'
x,y=a['cgroupPeakMiB'],b['cgroupPeakMiB']
assert isinstance(x,(int,float)) and isinstance(y,(int,float)) and x>0 and y>0,'CGROUP_MEASUREMENT_UNAVAILABLE'
pct=round((x-y)/x*100,2)
print('DARK_RESOURCE_FULL_COMPARE '+json.dumps({'scope':492,'hashMatch':True,'sameCalls':True,'baselineCgroupPeakMiB':x,'optimizedCgroupPeakMiB':y,'savedPct':pct,'baselineSwapPeakMiB':a.get('swapPeakMiB'),'optimizedSwapPeakMiB':b.get('swapPeakMiB'),'baselineSwapAtEndMiB':a.get('swapAtEndMiB'),'optimizedSwapAtEndMiB':b.get('swapAtEndMiB'),'baselineMs':a['elapsedMs'],'optimizedMs':b['elapsedMs'],'oom':0}))
swap_ok=a.get('swapPeakMiB') is None or b.get('swapPeakMiB') is None or b['swapPeakMiB']<=a['swapPeakMiB']
print('DARK_RESOURCE_FULL_COMPARE_PASS' if pct>0 and swap_ok else 'DARK_RESOURCE_FULL_COMPARE_REVIEW')
PY
systemctl list-timers dark-live-scan.timer --no-pager
