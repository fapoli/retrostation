#!/bin/bash
# What runs on the screen of a computer prepared by setup-console.sh.
cd "$(dirname "$0")/.." || exit
if [ "${1:-}" != --updated ]; then rm -f "${XDG_RUNTIME_DIR:-/tmp}/retrostation-sound"; fi
# A new version has two tries to open, or the one before comes back.
if [ -e data/previous/commit ]; then
  echo >>data/previous/tries
  if [ "$(wc -l <data/previous/tries)" -gt 2 ]; then
    bash scripts/undo-update.sh --refuse
    exec bash scripts/console-session.sh
  fi
fi
# RetroStation loads meanwhile. The rest waits for the picture, because it would make it take longer.
if [ "${1:-}" != --updated ]; then (
  for _ in {1..100}; do
    if [ ! -d /run/retrostation ] || [ -e /run/retrostation/on ]; then break; fi
    sleep 0.05
  done
  openbox &
  # Lets the game be seen behind the menu and the messages.
  picom -b --backend glx --vsync --xrender-sync-fence
  bash scripts/console-screen.sh --sound
  exec bash scripts/console-screen.sh --follow
) & fi

# With an NVIDIA card, RetroStation is drawn by it, which Electron only manages with Vulkan.
drawing=()
nvidia=/usr/share/vulkan/icd.d/nvidia_icd.json
if [ -e /proc/driver/nvidia/version ] && [ -e "$nvidia" ]; then
  export VK_DRIVER_FILES=$nvidia
  if xrandr --listproviders | grep -q name:NVIDIA-G; then export __NV_PRIME_RENDER_OFFLOAD=1; fi
  drawing=(--use-angle=vulkan --enable-features=Vulkan,DefaultANGLEVulkan,VulkanFromANGLE)
fi
node_modules/electron/dist/electron "${drawing[@]}" . --console "$@" &
app=$!
trap 'kill "$app"' TERM INT HUP
if [ -e data/previous/commit ]; then
  (sleep 90 && [ -e data/previous/commit ] && kill -KILL "$app") &
fi
wait "$app"
code=$?
while kill -0 "$app" 2>/dev/null; do
  wait "$app"
  code=$?
done
# It closes with 75 after an update, to open again right away.
if [ "$code" = 75 ]; then exec bash scripts/console-session.sh --updated; fi
exit "$code"
