#!/bin/bash
# Brings back the version of RetroStation from before the last update. With --refuse, the new one is
# not offered again.
{
  cd "$(dirname "$0")/.." || exit
  before=data/previous
  [ -e "$before/commit" ] || exit
  if [ "${1:-}" = --refuse ]; then git rev-parse HEAD >data/refused; fi
  for part in dist node_modules; do
    if [ -e "$before/$part" ]; then
      rm -rf "$part"
      mv "$before/$part" "$part"
    fi
  done
  git reset --quiet --hard "$(cat "$before/commit")"
  rm -rf "$before"
  exit
}
