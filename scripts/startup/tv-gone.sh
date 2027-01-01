#!/bin/sh
# While the computer turns off, tells an NVIDIA card that it has no TV. Otherwise the TV shows a white
# screen with coloured dots once the screen of RetroStation closes.
[ "$(systemctl is-system-running)" = stopping ] || exit 0
for connector in /sys/class/drm/card*-*; do
  [ "$(basename "$(readlink -f "$connector/device/device/driver")")" = nvidia ] || continue
  echo off >"$connector/status"
done
