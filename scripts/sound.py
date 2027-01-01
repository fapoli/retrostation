#!/usr/bin/env python3
"""Finds where the sound goes: to the headphones when there are any, or else to the TV.

Prints "headphones" or "tv" and the number of its output. With --follow it keeps running, and runs
the command that comes next each time headphones are plugged in or out.
"""

import json
import os
import re
import subprocess
import sys
import time

# Where the system shows its devices.
SYSTEM = "/sys"
HEADPHONES = ("headphones", "headset")
# How long the system may take to add an output after it changes what a card is used for.
CHANGING = 2


def info(thing):
    return thing.get("info") or {}


def props(thing):
    return info(thing).get("props") or {}


def params(thing, name):
    return (info(thing).get("params") or {}).get(name) or []


def details(route):
    """The details of a socket, which come as a list of names and values."""
    flat = (route.get("info") or [])[1:]
    return dict(zip(flat[::2], flat[1::2]))


def is_gamepad(device):
    """Whether it is the sound of a gamepad, like the ones of the PlayStation with a cable."""
    path = SYSTEM + props(device).get("device.sysfs.path", "").removeprefix("/sys")
    usb = re.match(r"(.*/\d+-[\d.]+)/", path + "/")
    folders = (name for _, names, _ in os.walk(usb[1]) for name in names) if usb else ()
    return any(re.fullmatch(r"js\d+", name) for name in folders)


def plugged(device, types):
    """The sockets of a card that have something of a type plugged in."""
    return [
        route
        for route in params(device, "EnumRoute")
        if route.get("direction") == "Output"
        and route.get("available") == "yes"
        and details(route).get("port.type") in types
    ]


def outputs(things, device=None):
    return [
        thing
        for thing in things
        if props(thing).get("media.class") == "Audio/Sink"
        and (device is None or props(thing).get("device.id") == device["id"])
    ]


def devices(things):
    return [thing for thing in things if props(thing).get("media.class") == "Audio/Device"]


def is_tv(output):
    names = ("node.name", "node.description", "node.nick", "device.profile.description")
    return any(re.search("hdmi|displayport", str(props(output).get(name)), re.I) for name in names)


def headphones(things):
    """The cards with headphones, the last one connected first. USB ones are a card themselves."""
    return [
        device
        for device in sorted(devices(things), key=lambda device: -device["id"])
        if plugged(device, HEADPHONES)
        or (props(device).get("device.bus") == "usb" and not is_gamepad(device))
    ]


def profile_for(device, types):
    """What a card has to be used for, for the sound to come out of a socket. None if it already is."""
    wanted = {index for route in plugged(device, types) for index in route.get("profiles", [])}
    if any(profile.get("index") in wanted for profile in params(device, "Profile")):
        return None
    usable = [p for p in params(device, "EnumProfile") if p.get("index") in wanted]
    return max(usable, key=lambda p: p.get("priority", 0), default={}).get("index")


def choose(things):
    """The kind of output, its card, and the output itself when it is there."""
    for device in headphones(things):
        found = [output for output in outputs(things, device) if not is_tv(output)]
        if found or profile_for(device, HEADPHONES) is not None:
            return "headphones", device, found[0] if found else None
    tvs = [output for output in outputs(things) if is_tv(output)]
    if tvs:
        return "tv", None, tvs[0]
    for device in devices(things):
        if profile_for(device, ("hdmi",)) is not None:
            return "tv", device, None
    return None


def look():
    return json.loads(subprocess.run(["pw-dump"], capture_output=True, check=True).stdout)


def find():
    """Like choose, and prepares the card when it is being used for something else."""
    until = time.monotonic() + CHANGING
    asked = False
    while True:
        chosen = choose(look())
        if not chosen or chosen[2]:
            return chosen and (chosen[0], chosen[2]["id"])
        kind, device, _ = chosen
        if not asked:
            profile = profile_for(device, HEADPHONES if kind == "headphones" else ("hdmi",))
            subprocess.run(["wpctl", "set-profile", str(device["id"]), str(profile)], check=False)
            asked = True
        if time.monotonic() > until:
            return None
        time.sleep(0.1)


def follow(command):
    """Notices each change in the headphones, by looking again when something in the system changes."""
    known = {}
    before = None
    reader = json.JSONDecoder()
    text = ""
    monitor = subprocess.Popen(["pw-dump", "--monitor"], stdout=subprocess.PIPE)
    while chunk := os.read(monitor.stdout.fileno(), 1 << 20):
        text += chunk.decode("utf8", "replace")
        while text := text.lstrip():
            try:
                things, end = reader.raw_decode(text)
            except json.JSONDecodeError:
                break
            text = text[end:]
            for thing in things:
                if info(thing):
                    known[thing["id"]] = thing
                else:
                    known.pop(thing["id"], None)
        if text:
            continue
        chosen = choose(known.values())
        now = None
        if chosen and chosen[0] == "headphones":
            now = (chosen[1]["id"], chosen[2] and chosen[2]["id"])
        if now != before:
            subprocess.Popen(command)
        before = now


if __name__ == "__main__":
    if sys.argv[1:2] == ["--follow"]:
        follow(sys.argv[2:])
    elif found := find():
        print(*found)
