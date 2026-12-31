"""Says whether the Bluetooth gamepads are still there, long before the system notices.

One that is turned off goes silent without saying so, and stays connected for seconds. For each line
that it reads, it asks them for something small. It says yes when one answers, no when none does,
and maybe when it can't tell. Only the ones that have answered before count as silent. With any other
gamepad connected it says yes.
"""

import glob
import sys
import time

import dbus

BLUEZ = "org.bluez"
DEVICE = "org.bluez.Device1"
CHARACTERISTIC = "org.bluez.GattCharacteristic1"
# The version, the maker and the model, which never change.
ASKED = [f"0000{short}-0000-1000-8000-00805f9b34fb" for short in ("2a26", "2a29", "2a50")]
# How long to wait for an answer, in seconds. They usually take 0.03.
PATIENCE = 0.05
# How many questions in a row have to go without an answer.
MISSES = 2
# How often to look for the gamepads that are connected, in seconds.
LOOK = 0.3
SILENT = ("org.freedesktop.DBus.Error.NoReply", "org.bluez.Error.InProgress")


def gamepads(bus):
    """What to ask each connected gamepad, by its path. None if it can't be asked."""
    manager = dbus.Interface(
        bus.get_object(BLUEZ, "/", introspect=False), "org.freedesktop.DBus.ObjectManager"
    )
    objects = manager.GetManagedObjects()
    pads = {}
    for path, parts in objects.items():
        device = parts.get(DEVICE, {})
        if device.get("Icon") == "input-gaming" and device.get("Connected"):
            pads[path] = None
    for asked in reversed(ASKED):
        for path, parts in objects.items():
            if parts.get(CHARACTERISTIC, {}).get("UUID") == asked:
                pad = "/".join(path.split("/")[:5])
                if pad in pads:
                    pads[pad] = path
    return pads


def answer(bus, path):
    """Whether a gamepad answers one question, or None when that can't be told."""
    try:
        thing = bus.get_object(BLUEZ, path, introspect=False)
        options = dbus.Dictionary({}, signature="sv")
        thing.ReadValue(options, dbus_interface=CHARACTERISTIC, timeout=PATIENCE)
        return True
    except dbus.DBusException as error:
        return False if error.get_dbus_name() in SILENT else None


def answers(bus, path):
    """Whether a gamepad answers. Only several misses in a row count, as messages can get lost."""
    for _ in range(MISSES):
        asked = time.monotonic()
        said = answer(bus, path)
        if said is not False:
            return said
        time.sleep(max(0, asked + PATIENCE - time.monotonic()))
    return False


def anyone(bus, pads, answered):
    """Whether a gamepad is there, or None. Remembers the ones that answered."""
    answered.intersection_update(pads)
    if not pads:
        return None
    if len(glob.glob("/dev/input/js*")) > len(pads):
        return True
    all_said = set()
    for pad, path in pads.items():
        said = answers(bus, path) if path else None
        if said:
            answered.add(pad)
        elif pad not in answered:
            said = None
        all_said.add(said)
    return True if True in all_said else None if None in all_said else False


def main():
    bus = dbus.SystemBus()
    answered = set()
    pads = {}
    looked = -LOOK
    for _ in sys.stdin:
        try:
            if time.monotonic() - looked > LOOK:
                pads = gamepads(bus)
                looked = time.monotonic()
            here = anyone(bus, pads, answered)
        except dbus.DBusException:
            here = None
        print({True: "yes", False: "no", None: "maybe"}[here], flush=True)


if __name__ == "__main__":
    main()
