#!/bin/bash
# Run by the system right before it sleeps and right after. Lets Bluetooth wake the computer.

# The addresses of the gamepads that are connected.
gamepads() {
  local address
  for address in $(timeout 3 bluetoothctl devices Connected | awk '$1 == "Device" { print $2 }'); do
    if timeout 3 bluetoothctl info "$address" | grep -q 'Icon: input-gaming'; then echo "$address"; fi
  done
}

case $1 in
  pre) ;;
  post)
    systemd-run --quiet --collect --no-block "$(readlink -f "$0")" refresh
    exit 0
    ;;
  refresh)
    # Some adapters wake up without answering to gamepads, until their driver is loaded again.
    sleep 10
    if [ -z "$(gamepads)" ] && modprobe -r btusb; then
      sleep 1
      modprobe btusb
    fi
    exit 0
    ;;
  *) exit 0 ;;
esac

# Everything between the Bluetooth adapter and the computer has to be allowed to wake it.
for adapter in /sys/class/bluetooth/hci*; do
  part=$(readlink -f "$adapter/device") || continue
  while [ "$part" != / ] && [ "$part" != /sys/devices ]; do
    if [ -e "$part/idVendor" ] && [ -n "$(cat "$part/power/wakeup" 2>/dev/null)" ]; then
      echo enabled >"$part/power/wakeup"
    fi
    part=$(dirname "$part")
  done
done

# Disconnecting turns the gamepads off. Losing the connection makes them call, which wakes the
# computer. Xbox ones that were never updated call for a while in any case.
connected=$(gamepads)
[ -n "$connected" ] || exit 0
for address in $connected; do
  if timeout 3 bluetoothctl info "$address" | grep -qiE 'Modalias: .*v045Ep02(E0|FD)'; then old=yes; fi
  timeout 5 bluetoothctl disconnect "$address" >/dev/null
done

# When a gamepad is slow to disconnect, the system stops listening for it until Bluetooth restarts.
sleep 2
timeout 5 bluetoothctl power off >/dev/null
[ -z "${old:-}" ] || sleep 35
timeout 5 bluetoothctl power on >/dev/null
sleep 2
exit 0
