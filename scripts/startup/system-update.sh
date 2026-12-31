#!/bin/bash
# The updates of Ubuntu that need a restart. "look" gets them ready and says whether there are any by
# leaving a file, and "install" installs them. retrostation-system@.service runs it as root.
set -euo pipefail
export DEBIAN_FRONTEND=noninteractive NEEDRESTART_SUSPEND=1
READY=${READY:-/run/retrostation-system}
RESTART=${RESTART:-/run/reboot-required}
CORE='^(nvidia-|libnvidia-|xserver-xorg-video-nvidia-|linux-(image|modules|headers|objects|signatures|generic|firmware))'

upgrade() {
  apt-get -yq -o DPkg::Lock::Timeout=600 -o Dpkg::Options::=--force-confdef \
    -o Dpkg::Options::=--force-confold upgrade --with-new-pkgs "$@"
}

# Whether what is on the list needs a restart. A new system core has to come with its graphics
# driver, when the one in use did.
needs_restart() {
  local list=$1 version drivers
  drivers=$(dpkg-query -W -f '${db:Status-Abbrev}\n' 'linux-modules-nvidia-*' 2>/dev/null || true)
  if grep -q ^ii <<<"$drivers"; then
    for version in $(sed -nE 's/^linux-image-([0-9].*)$/\1/p' <<<"$list"); do
      grep -qE "^linux-modules-nvidia-.*-$version\$" <<<"$list" || return 1
    done
  fi
  [ -e "$RESTART" ] || grep -qE "$CORE" <<<"$list"
}

case "${1:-}" in
  look)
    rm -f "$READY"
    renice -n 19 $$ >/dev/null
    dpkg --configure -a
    apt-get update -q
    if needs_restart "$(upgrade -s | awk '/^Inst /{print $2}')"; then
      upgrade --download-only
      touch "$READY"
    fi
    ;;
  install)
    systemd-inhibit --what=sleep:shutdown:handle-power-key --who=RetroStation --why='Updating' \
      "$0" install-now
    rm -f "$READY"
    ;;
  install-now) upgrade ;;
  *) exit 2 ;;
esac
