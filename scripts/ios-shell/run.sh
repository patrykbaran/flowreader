#!/bin/sh
# Usage: scripts/ios-shell/run.sh SIMULATOR_UDID APP   Installs the shell and prints the on-device test log.
xcrun simctl install "$1" "$2"
log=$(mktemp)
xcrun simctl launch --console --terminate-running-process "$1" local.flowreader.shell test >"$log" 2>&1 &
pid=$!
i=0
while [ $i -lt 150 ] && ! grep -qE "LOG DONE|FAIL exception|LOG ERROR Script error" "$log"; do sleep 1; i=$((i + 1)); done
kill $pid 2>/dev/null
cut -c1-420 "$log"; ! grep -q "LOG FAIL" "$log" && grep -q "LOG DONE" "$log"; r=$?
rm -f "$log"; exit $r
