#!/usr/bin/env bash
# Offline candidate tests only.
set -euo pipefail
repo="$(git -C "$(dirname "$0")" rev-parse --show-toplevel)"
base=5afe1f51996a2fcc86e22ee357ea834622eb93c8
stage="$(mktemp -d)"
trap 'rm -rf "$stage"' EXIT
cd "$repo"
mkdir "$stage/operational" "$stage/baseline"
cp operational/*.mjs operational/*.py "$stage/operational/"
cp operational/*.mjs operational/*.py "$stage/baseline/"
for f in current-v108-collect-daily.mjs common-trade-shadow-v108.mjs candidate-evidence-v108.mjs current-v108-snapshot.mjs daily-v108-scan.mjs; do
 git show "$base:operational/$f" > "$stage/baseline/$f"
done
zip=.github/workflows/DARK-SYNC-r14-API-PILOT.zip
printf '%s  %s\n' 13475cbff8f9c6d94d9e1c5ecc661edeb9531b76979dcbb863590387f93a0152 "$zip" | sha256sum -c
unzip -q "$zip" -d "$stage/r14"
(cd "$stage/r14" && python3 verify-r14.py --verify-only)
export DARK_R14_ROOT="$stage/r14/scanner"
cd "$stage"
node --test operational/test-strategy-integration-shadow-v108.mjs operational/test-historical-quality-shadow-v108.mjs operational/test-minute-cross-check-shadow-v108.mjs operational/test-minute-role-shadow-v108.mjs
node operational/test-pullback-bottom-review.mjs
node operational/test-momentum-compression.mjs
for t in test-grade-approval test-approved-five-v108 test-core-quality-v108 test-sensitive-research-queue test-candidate-pass-v108 test-candidate-evidence-v108 test-daily-v108-session test-basic-discovery-v108 test-watch-retention-v108 test-daily-v108-recovery test-daily-v108-collector test-gap-audit-v108 test-v108-data-quality; do
 node "operational/$t.mjs" "$DARK_R14_ROOT"
done
python3 operational/test-current-v108-research.py "$DARK_R14_ROOT"
python3 operational/test-dip-reclaim-research.py
echo DARK_STRATEGY_INTEGRATION_OFFLINE_PASS
