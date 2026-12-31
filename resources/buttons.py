"""Gives the Bluetooth gamepads of Xbox the right buttons, for every program on Linux.

Some of them send their buttons one after another, and others with gaps, while they all describe
them with gaps. The same one can change after pairing it again. They all start with gaps. If one
sends a button that only the other kind has, it is changed, and that is kept for each gamepad.

It also says home when the home button of any gamepad is pressed for a moment, and makes the one in
use of Xbox rumble for the milliseconds that it reads, in a way that ends by itself. With 0 it stops
every motor. It says yes or no when it starts or stops being able to. It says held when the home
button has been down for long, which is how a gamepad is turned off, and released after that.
"""

import fcntl
import json
import os
import re
import select
import struct
import sys
import time

MICROSOFT = 0x045E
BLUETOOTH = 5
BUTTON = 0x90000
VIEW, HOME = 0xC0224, 0xC0223
EVENT = struct.Struct("llHHi")
ENTRY = struct.Struct("=BBHI32s")
READ, WRITE = 0x80284504, 0x40284504
KEY, MISC, SCAN = 1, 4, 4
# A report of rumble: the light motor, its strength out of 100, its length in 10 ms, and no repeats.
RUMBLE, LIGHT, ALL, STRENGTH = 3, 1, 15, 100

A, B, C, X, Y, Z, TL, TR, TL2, TR2, SELECT, START, MODE, THUMBL, THUMBR = range(304, 319)
KEY_BACK, KEY_HOMEPAGE = 158, 172
HOMES = (MODE, KEY_HOMEPAGE)
# The longest press that counts, in seconds. Held for longer, it turns the gamepad off.
SHORT = 0.6
# How long the home button is down before it counts as held, in seconds.
LONG = 2

LAYOUTS = {
    "together": [A, B, X, Y, TL, TR, SELECT, START, THUMBL, THUMBR, KEY_HOMEPAGE, C, Z, MODE, TL2],
    "apart": [A, B, C, X, Y, Z, TL, TR, TL2, TR2, KEY_BACK, START, MODE, THUMBL, THUMBR],
}
VIEWS = {"together": KEY_BACK, "apart": SELECT}
# The buttons that only one of the two kinds sends.
ONLY = {3: "together", 6: "together", 9: "together", 10: "together", 11: "together"}
ONLY |= {12: "apart", 13: "apart", 14: "apart", 15: "apart"}


def key_of(fd, scan):
    entry = bytearray(ENTRY.pack(0, 4, 0, 0, struct.pack("=I", scan)))
    fcntl.ioctl(fd, READ, entry)
    return ENTRY.unpack(entry)[3]


def set_key(fd, scan, key):
    fcntl.ioctl(fd, WRITE, ENTRY.pack(0, 4, 0, key, struct.pack("=I", scan)))


def describes_gaps(fd):
    try:
        key_of(fd, BUTTON + 15)
        key_of(fd, VIEW)
        return True
    except OSError:
        return False


def apply(fd, kind):
    for i, key in enumerate(LAYOUTS[kind]):
        set_key(fd, BUTTON + 1 + i, key)
    set_key(fd, VIEW, VIEWS[kind])


def motor_of(path):
    """Opens the way to send reports to a gamepad, or gives None if it is not allowed."""
    try:
        raw = os.listdir(f"/sys/class/input/{os.path.basename(path)}/device/device/hidraw")[0]
        return os.open(f"/dev/{raw}", os.O_WRONLY | os.O_NONBLOCK)
    except (OSError, IndexError):
        return None


def found():
    """The path and the address of each gamepad, and whether it is a Bluetooth one of Microsoft."""
    with open("/proc/bus/input/devices", encoding="utf8", errors="replace") as file:
        blocks = file.read().split("\n\n")
    pads = {}
    for block in blocks:
        ids = re.search(r"Bus=(\w+) Vendor=(\w+)", block)
        event = re.search(r"Handlers=.*\b(event\d+)\b", block)
        address = re.search(r"Uniq=(\S+)", block)
        if not ids or not event or not re.search(r"\bjs\d+\b", block):
            continue
        xbox = (int(ids[1], 16), int(ids[2], 16)) == (BLUETOOTH, MICROSOFT) and address is not None
        pads[f"/dev/input/{event[1]}"] = (address[1].lower() if address else "", xbox)
    return pads


class Pads:
    def __init__(self, file):
        self.file = file
        self.open = {}
        self.can = False
        self.held = False
        try:
            with open(file, encoding="utf8") as saved:
                self.kinds = {k: v for k, v in json.load(saved).items() if v in LAYOUTS}
        except (OSError, ValueError, AttributeError):
            self.kinds = {}

    def save(self):
        with open(f"{self.file}.part", "w", encoding="utf8") as saved:
            json.dump(self.kinds, saved)
        os.replace(f"{self.file}.part", self.file)

    def look(self):
        pads = found()
        for path in [path for path in self.open if path not in pads]:
            self.close(path)
        for path, (address, xbox) in pads.items():
            if path in self.open:
                if xbox and self.open[path]["motor"] is None:
                    self.open[path]["motor"] = motor_of(path)
                continue
            try:
                fd = os.open(path, os.O_RDONLY | os.O_NONBLOCK)
            except OSError:
                continue
            gaps = xbox and describes_gaps(fd)
            kind = self.kinds.get(address, "apart")
            self.open[path] = {"fd": fd, "address": address, "gaps": gaps, "scan": 0, "kind": kind}
            self.open[path] |= {"motor": motor_of(path) if xbox else None, "used": 0, "home": 0, "down": False}
            if gaps:
                apply(fd, kind)

    def close(self, path):
        pad = self.open.pop(path)
        os.close(pad["fd"])
        if pad["motor"] is not None:
            os.close(pad["motor"])

    def tell(self):
        can = any(pad["motor"] is not None for pad in self.open.values())
        if can != self.can:
            self.can = can
            print("yes" if can else "no", flush=True)
        now = time.monotonic()
        held = any(pad["down"] and now - pad["home"] > LONG for pad in self.open.values())
        if held != self.held:
            self.held = held
            print("held" if held else "released", flush=True)

    def rumble(self, duration):
        pads = [pad for pad in self.open.values() if pad["motor"] is not None]
        if not pads:
            return
        if duration == 0:
            for pad in pads:
                self.send(pad, bytes([RUMBLE, ALL, 0, 0, 0, 0, 0, 0, 0]))
            return
        length = max(1, min(255, round(duration / 10)))
        report = bytes([RUMBLE, LIGHT, 0, 0, 0, STRENGTH, length, 0, 0])
        self.send(max(pads, key=lambda pad: pad["used"]), report)

    def send(self, pad, report):
        try:
            os.write(pad["motor"], report)
        except OSError:
            pass

    def read(self, path):
        pad = self.open[path]
        pad["used"] = time.monotonic()
        try:
            data = os.read(pad["fd"], EVENT.size * 64)
        except BlockingIOError:
            return
        except OSError:
            self.close(path)
            return
        for _, _, kind, code, value in EVENT.iter_unpack(data):
            if kind == MISC and code == SCAN:
                pad["scan"] = value & 0xFFFFFFFF
            elif kind == KEY and value != 2:
                if code in HOMES:
                    self.home(pad, value)
                if value == 0 and pad["gaps"]:
                    self.released(pad, pad["scan"] - BUTTON)

    def home(self, pad, down):
        pad["down"] = bool(down)
        if down:
            pad["home"] = time.monotonic()
        elif time.monotonic() - pad["home"] < SHORT:
            print("home", flush=True)

    def released(self, pad, button):
        kind = ONLY.get(button)
        if kind is None or kind == pad["kind"]:
            return
        apply(pad["fd"], kind)
        pad["kind"] = kind
        self.kinds[pad["address"]] = kind
        self.save()


def main():
    pads = Pads(sys.argv[1])
    while True:
        pads.look()
        pads.tell()
        by_fd = {pad["fd"]: path for path, pad in pads.open.items()}
        for fd in select.select([0, *by_fd], [], [], 0.3)[0]:
            if fd != 0:
                pads.read(by_fd[fd])
            else:
                said = os.read(0, 1024)
                if not said:
                    return
                asked = [int(word) for word in said.split() if word.isdigit()]
                if 0 in asked:
                    pads.rumble(0)
                if asked and asked[-1]:
                    pads.rumble(asked[-1])


if __name__ == "__main__":
    main()
