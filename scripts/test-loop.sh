#!/usr/bin/env bash
# Runs the integration test N times in a row and counts failures.
# This is for reproducing and for proving stability. It is NOT a retry:
# every run counts, and one failure fails the whole loop.
#
# Usage: scripts/test-loop.sh [N]   (default 20)
set -u
N="${1:-20}"
fail=0
for i in $(seq 1 "$N"); do
  if npx jest --runInBand --silent >/dev/null 2>&1; then
    echo "run $i: pass"
  else
    echo "run $i: FAIL"
    fail=$((fail + 1))
  fi
done
echo "$fail / $N runs failed"
[ "$fail" -eq 0 ]
