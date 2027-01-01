#!/bin/bash
# Makes the processor run at its full speed with "on", and as it was before with "off".
# retrostation-fast.service runs it as root while a game is open.
set -euo pipefail
CPUS=${CPUS:-/sys/devices/system/cpu}
BEFORE=${BEFORE:-/run/retrostation-speed}

case "${1:-}" in
  on)
    [ ! -e "$BEFORE" ] || exit 0
    for file in "$CPUS"/cpu[0-9]*/cpufreq/scaling_governor; do
      [ -e "$file" ] || continue
      grep -qw performance "${file%/*}/scaling_available_governors" || continue
      echo "$file $(<"$file")" >>"$BEFORE"
      echo performance >"$file"
    done
    ;;
  off)
    [ -e "$BEFORE" ] || exit 0
    while read -r file governor; do echo "$governor" >"$file"; done <"$BEFORE"
    rm "$BEFORE"
    ;;
  *) echo 'Use it with "on" or "off".' >&2; exit 1 ;;
esac
