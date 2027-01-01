#!/bin/bash
# Turns a computer with Ubuntu Server into a RetroStation console:
#   curl -fsSL https://raw.githubusercontent.com/fapoli/retrostation/main/install.sh | bash
# On a console, it updates RetroStation and sets it up again. The games and the saves stay.
set -euo pipefail

REPO=https://github.com/fapoli/retrostation.git
FOLDER=$HOME/retrostation
OLDEST=26.04

fail() { printf '\n%s\n' "$1" >&2; exit 1; }
step() { printf '\n\033[1m%s\033[0m\n' "$1"; }

check() {
  [ "$(uname -s)" = Linux ] || fail 'RetroStation is installed on a computer with Ubuntu Server.'
  . /etc/os-release
  [ "$ID" = ubuntu ] || fail 'RetroStation needs Ubuntu Server.'
  [ "$(printf '%s\n' "$OLDEST" "$VERSION_ID" | sort -V | head -1)" = "$OLDEST" ] ||
    fail "RetroStation needs Ubuntu Server $OLDEST or later. This is $VERSION_ID."
  [ "$(id -u)" -ne 0 ] || fail 'Run it as your own user, without sudo.'
  [ ! -e /etc/systemd/system/display-manager.service ] ||
    fail 'This Ubuntu has a desktop, which RetroStation would replace. Use Ubuntu Server.'
}

# Asks for the password once, and keeps it from being asked again until this ends.
ask_password() {
  sudo -v || fail 'RetroStation needs your password to be installed.'
  while sleep 50 && kill -0 $$ 2>/dev/null; do sudo -n -v; done </dev/null >/dev/null 2>&1 &
  trap "kill $! 2>/dev/null || true" EXIT
}

download() {
  if [ -d "$FOLDER/.git" ]; then
    [ -z "$(git -C "$FOLDER" status --porcelain --untracked-files=no)" ] ||
      fail "There are changes in $FOLDER that would be lost."
  elif [ -e "$FOLDER/package.json" ]; then
    git -C "$FOLDER" init --quiet --initial-branch=main
    git -C "$FOLDER" remote add origin "$REPO"
  elif [ -e "$FOLDER" ]; then
    fail "There is already something else in $FOLDER."
  else
    git clone --quiet "$REPO" "$FOLDER"
    return
  fi
  git -C "$FOLDER" fetch --quiet origin main
  git -C "$FOLDER" reset --quiet --hard FETCH_HEAD
}

restart() {
  step 'RetroStation is installed'
  echo 'The computer restarts in 10 seconds. Press Ctrl+C to do it later.'
  sleep 10
  sudo systemctl reboot
}

main() {
  check
  ask_password
  step 'Downloading RetroStation'
  if ! command -v git >/dev/null; then
    sudo apt-get update -q
    sudo DEBIAN_FRONTEND=noninteractive apt-get install -yq --no-install-recommends git ca-certificates
  fi
  download
  INSTALLING=1 bash "$FOLDER/scripts/setup-console.sh" </dev/null
  restart
}

main
