#!/bin/bash
# EXPERIMENT ONLY (issue #11173): the three trial games in parallel.
set -u
cd "$(dirname "$0")/../.."
D="scripts/exp/runs/$1"
mkdir -p "$D"
rm -f "$D"/*.jsonl "$D"/*.log
caffeinate -dims -w $$ &
pids=()
for f in premodern modern cube; do
  bun scripts/exp/arm-census-trial.ts play "$f" "$D" >"$D/$f.log" 2>&1 &
  pids+=($!)
done
rc=0
for p in "${pids[@]}"; do wait "$p" || rc=1; done
echo "done rc=$rc"
exit $rc
