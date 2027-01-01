#!/bin/bash
# Shows RetroStation on the TV when there is one, with its sound, and on the laptop's own screen when not.
# The sound goes to the headphones instead when there are any.
# With --follow it keeps running, and does it again each time a cable is plugged in or out.
# With --off it turns off every screen. With --picture it leaves the sound alone, and with --sound the
# picture.

# The state of every connector, which the system updates by itself.
connectors() { cat /sys/class/drm/card*-*/status 2>/dev/null; }

# Turns on one screen and turns off the others.
show() {
  local chosen=$1 state=$2 others=() mode=(--auto) output
  while read -r output; do
    [ "$output" = "$chosen" ] || others+=(--output "$output" --off)
  done < <(awk '/ (dis)?connected/ { print $1 }' <<<"$state")
  if ! own "$chosen" && details "$chosen" | grep -q '^  3840x2160 '; then
    if full_4k "$chosen"; then mode=(--mode 3840x2160 --rate 60); else mode=(--mode 1920x1080 --rate 60); fi
  fi
  xrandr --current "${others[@]}" --output "$chosen" --primary "${mode[@]}" ||
    xrandr "${others[@]}" --output "$chosen" --primary --auto
}

# What the system knows about a screen, without asking the screen again, which takes a while.
details() { xrandr --current --verbose | awk -v name="$1" '/^[^ \t]/ { on = $1 == name } on'; }

# Whether a screen takes 4K at 60 with all its colours. Over HDMI, a TV that does says so with the
# mark of HDMI 2 (d85dc4). Samsung TVs only do with "Input Signal Plus" turned on for that input.
full_4k() {
  [[ $1 != HDMI* ]] || details "$1" | tr -d ' \t\n' | grep -q d85dc4
}

# Whether a screen is part of the laptop.
own() { [[ $1 =~ ^(eDP|LVDS|DSI) ]]; }

# Tells RetroStation that the sound goes where it should.
heard() { touch "${XDG_RUNTIME_DIR:-/tmp}/retrostation-sound"; }

# How loud the headphones are, out of 100. RetroStation keeps it in a file when it is changed. The TV
# gets everything, because it has its own volume.
loudness() {
  local volume
  volume=$(cat data/headphones 2>/dev/null)
  if [[ $volume =~ ^[0-9]+$ ]]; then echo "$volume"; else echo 50; fi
}

# Sends the sound to the headphones, or else to the TV, whose output appears a moment after the
# picture.
sound() {
  local tv=$1 kind id
  for _ in {1..10}; do
    read -r kind id < <(python3 scripts/sound.py)
    if [ "$kind" = headphones ]; then
      wpctl set-volume "$id" "$(loudness)%"
      wpctl set-default "$id"
      heard
      return
    fi
    if [ -z "$tv" ]; then
      wpctl clear-default
      heard
      return
    fi
    if [ "$kind" = tv ]; then
      wpctl set-default "$id"
      wpctl set-volume "$id" 1.0
      heard
      # Half a minute of silence, because a TV takes a while to play the first thing it gets.
      head -c 5760000 /dev/zero | pw-cat --playback --raw --rate 48000 --channels 2 --format s16 -
      return
    fi
    sleep 1
  done
}

choose() {
  local state output laptop='' tv=''
  if [ "$1" = --sound ]; then state=$(xrandr --current); else state=$(xrandr); fi
  while read -r output; do
    if own "$output"; then laptop=${laptop:-$output}; else tv=${tv:-$output}; fi
  done < <(awk '$2 == "connected" { print $1 }' <<<"$state")
  if [ "$1" != --sound ] && [ -n "$tv$laptop" ]; then show "${tv:-$laptop}" "$state"; fi
  if [ "$1" = --picture ]; then return; fi
  sound "$tv" 2>/dev/null &
}

# How many times a screen disconnects in 14 seconds. A TV that can't read the picture does it over
# and over.
drops() {
  local count=0 before now
  before=$(connectors)
  for _ in {1..70}; do
    sleep 0.2
    now=$(connectors)
    [ "$now" = "$before" ] || count=$((count + 1))
    before=$now
  done
  echo $((count / 2))
}

# Goes down to a lighter picture until the TV holds it.
settle() {
  local tv size retried=''
  while true; do
    tv=$(xrandr | awk '$2 == "connected" && $3 == "primary" { print $1 }')
    size=$(xrandr | awk '/\*/ { print $1; exit }')
    if [ -z "$tv" ] || own "$tv" || [ "$(drops)" -lt 2 ]; then return; fi
    # Some TVs only hold 4K at 60 when they are already showing 4K at 30.
    if [ "$size" = 3840x2160 ] && [ -z "$retried" ]; then
      retried=1
      xrandr --output "$tv" --mode "$size" --rate 30
      sleep 4
      xrandr --output "$tv" --mode "$size" --rate 60
      continue
    fi
    case $size in
      3840x2160) size=1920x1080 ;;
      1920x1080) size=1280x720 ;;
      *) return ;;
    esac
    echo "$tv doesn't hold the picture: trying $size"
    xrandr --output "$tv" --mode "$size" --rate 60
  done
}

cd "$(dirname "$0")/.." || exit
if [ "${1:-}" = --off ]; then
  off=()
  while read -r output; do off+=(--output "$output" --off); done < <(xrandr | awk '$2 == "connected" { print $1 }')
  xrandr "${off[@]}"
  exit
fi
if [ "${1:-}" != --follow ]; then
  choose "${1:-}"
  exit
fi
while true; do
  python3 scripts/sound.py --follow bash scripts/console-screen.sh --sound
  sleep 2
done &
settle
before=$(connectors)
while sleep 2; do
  [ "$(connectors)" = "$before" ] && continue
  # A TV can disconnect for a moment by itself, for example when it changes its settings.
  sleep 3
  now=$(connectors)
  [ "$now" = "$before" ] && continue
  choose ''
  settle
  before=$(connectors)
done
