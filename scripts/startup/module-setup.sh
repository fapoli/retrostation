#!/bin/bash
# Part of dracut: has the graphics cards ready from the beginning, so that the TV shows something soon.

check() { return 255; }

depends() { echo plymouth; }

# The drivers of the graphics cards of this computer.
drivers() {
  local card driver
  if modinfo nvidia_drm >/dev/null 2>&1; then echo nvidia_drm; fi
  for card in /sys/class/drm/card*/device/driver/module; do
    [ -e "$card" ] || continue
    driver=$(basename "$(readlink -f "$card")")
    case $driver in
      nvidia*) ;;
      # NVIDIA's own driver takes its place after restarting.
      nouveau) modinfo nvidia_drm >/dev/null 2>&1 || echo nouveau ;;
      *) echo "$driver" ;;
    esac
  done | sort -u
}

installkernel() {
  # shellcheck disable=SC2046
  instmods $(drivers)
  # Only newer cards need the firmware, which is big.
  if [[ $(nvidia-smi -q 2>/dev/null) =~ GSP\ Firmware\ Version\ *:\ *N/A ]]; then
    rm -rf "$initdir"/usr/lib/firmware/nvidia/*/gsp_*.bin
  fi
}

install() {
  mkdir -p "$initdir/etc/modules-load.d"
  drivers >"$initdir/etc/modules-load.d/retrostation.conf"
}
