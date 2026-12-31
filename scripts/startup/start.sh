#!/bin/bash
# The first thing on the screen of a computer prepared by setup-console.sh.
scripts=$(cd "$(dirname "$0")/.." && pwd)
xset s off -dpms
exec python3 "$scripts/startup/spinner.py" "$RUNTIME_DIRECTORY/done" bash "$scripts/console-screen.sh" --picture
