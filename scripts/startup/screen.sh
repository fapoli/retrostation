#!/bin/bash
# Starts the graphics of a computer prepared by setup-console.sh. With several graphics cards, it only
# uses the one that has the TV. Without a TV, it leaves the choice to X. An NVIDIA card puts each
# picture together before sending it, so that it tears less.
config=/run/retrostation-screen.conf
rm -f "$config"

# The PCI address of the card with a TV connected.
tv_card() {
  local connector
  for connector in /sys/class/drm/card*-*; do
    [[ $connector =~ -(eDP|LVDS|DSI|Writeback) ]] && continue
    if [ "$(cat "$connector/status" 2>/dev/null)" = connected ]; then
      basename "$(readlink -f "$connector/device/device")"
      return
    fi
  done
}

cards=(/sys/class/drm/card*/device/driver)
address=$(tv_card)
driver=modesetting
whole=
if [ "$(basename "$(readlink -f "/sys/bus/pci/devices/$address/driver")")" = nvidia ]; then
  driver=nvidia
  whole='Option "MetaModes" "nvidia-auto-select +0+0 {ForceCompositionPipeline=On}"'
fi
if { [ "${#cards[@]}" -gt 1 ] || [ "$driver" = nvidia ]; } &&
  [[ $address =~ ^([0-9a-f]+):([0-9a-f]+):([0-9a-f]+)\.([0-9])$ ]]; then
  bus=$((16#${BASH_REMATCH[2]}))@$((16#${BASH_REMATCH[1]})):$((16#${BASH_REMATCH[3]})):${BASH_REMATCH[4]}
  cat >"$config" <<END
Section "ServerFlags"
  Option "AutoAddGPU" "off"
EndSection
Section "Device"
  Identifier "TV"
  Driver "$driver"
  BusID "PCI:$bus"
EndSection
Section "Screen"
  Identifier "TV"
  Device "TV"
  $whole
EndSection
END
fi

# X would stop for seconds, with the TV on, until the rest of the system answers.
export DBUS_SYSTEM_BUS_ADDRESS=unix:path=/dev/null
options=()
if [ -e "$config" ]; then options=(-config "$config"); fi
exec /usr/bin/X :0 vt1 "${options[@]}" -keeptty -nolisten tcp -nocursor -noreset
