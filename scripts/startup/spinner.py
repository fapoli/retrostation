"""Covers the screen in black while a command turns it on, and then shows a spinner until RetroStation is
ready, which it says with a file.

Usage: spinner.py FILE COMMAND...
"""

import ctypes
import gzip
import os
import struct
import subprocess
import sys
import time

DONE, *TURN_ON = sys.argv[1:]
# Tells the others that the screen is on.
ON = os.path.join(os.path.dirname(DONE), "on")
LONGEST = 90
FADE = 12
# The pictures are made for a screen this wide.
WIDTH = 3840
# Bigger than any screen, because its size changes when it turns on.
COVER = 8192

x = ctypes.CDLL("libX11.so.6")
x.XOpenDisplay.restype = ctypes.c_void_p
x.XDefaultVisual.restype = ctypes.c_void_p
x.XDefaultGC.restype = ctypes.c_void_p
x.XCreateSimpleWindow.restype = ctypes.c_ulong
x.XRootWindow.restype = ctypes.c_ulong
x.XCreateImage.restype = ctypes.c_void_p


class Attributes(ctypes.Structure):
    _fields_ = [
        ("background_pixmap", ctypes.c_ulong),
        ("background_pixel", ctypes.c_ulong),
        ("border_pixmap", ctypes.c_ulong),
        ("border_pixel", ctypes.c_ulong),
        ("bit_gravity", ctypes.c_int),
        ("win_gravity", ctypes.c_int),
        ("backing_store", ctypes.c_int),
        ("backing_planes", ctypes.c_ulong),
        ("backing_pixel", ctypes.c_ulong),
        ("save_under", ctypes.c_int),
        ("event_mask", ctypes.c_long),
        ("do_not_propagate_mask", ctypes.c_long),
        ("override_redirect", ctypes.c_int),
        ("colormap", ctypes.c_ulong),
        ("cursor", ctypes.c_ulong),
    ]


OVERRIDE_REDIRECT = 1 << 9
Z_PIXMAP = 2

display = ctypes.c_void_p(x.XOpenDisplay(None))
if not display:
    sys.exit("There is no screen.")
screen = x.XDefaultScreen(display)
root = ctypes.c_ulong(x.XRootWindow(display, screen))
gc = ctypes.c_void_p(x.XDefaultGC(display, screen))
visual = ctypes.c_void_p(x.XDefaultVisual(display, screen))
depth = x.XDefaultDepth(display, screen)

window = ctypes.c_ulong(x.XCreateSimpleWindow(display, root, 0, 0, COVER, COVER, 0, 0, 0))
attributes = Attributes(override_redirect=1)
x.XChangeWindowAttributes(
    display, window, ctypes.c_ulong(OVERRIDE_REDIRECT), ctypes.byref(attributes)
)
x.XMapRaised(display, window)
x.XSync(display, 1)
turning_on = subprocess.Popen(TURN_ON)


def screen_size():
    """The size of the screen now."""
    parent = ctypes.c_ulong()
    left, top, wide, high, border, bits = (ctypes.c_uint() for _ in range(6))
    x.XGetGeometry(display, root, *map(ctypes.byref, (parent, left, top, wide, high, border, bits)))
    return wide.value, high.value


def shrink(grey, w, h, step):
    """Keeps one of every few pixels."""
    return b"".join(grey[y * w : y * w + w : step] for y in range(0, h, step))


def picture(grey, w, h, strength=1.0):
    """What X needs to draw a grey picture on black."""
    data = bytearray(4 * w * h)
    level = grey.translate(bytes(round(value * strength) for value in range(256)))
    for channel in range(3):
        data[channel::4] = level
    buffer = ctypes.create_string_buffer(bytes(data), len(data))
    image = x.XCreateImage(display, visual, depth, Z_PIXMAP, 0, buffer, w, h, 32, 0)
    return ctypes.c_void_p(image), buffer


with gzip.open(os.path.join(os.path.dirname(__file__), "spinner.gz")) as file:
    size, count, text_width, text_height, _ = struct.unpack("<5H", file.read(10))
    frames = [file.read(size * size) for _ in range(count)]
    text = file.read(text_width * text_height)

while turning_on.poll() is None:
    x.XClearWindow(display, window)
    x.XSync(display, 1)
    time.sleep(1 / 60)
width, height = screen_size()
open(ON, "w").close()

step = max(1, round(WIDTH / width))
if step > 1:
    frames = [shrink(frame, size, size, step) for frame in frames]
    text = shrink(text, text_width, text_height, step)
    size, text_width, text_height = (-(-n // step) for n in (size, text_width, text_height))

middle = width // 2
top = height // 2 - int(width * 0.036)
words = top + int(width * 0.058)
pictures = [picture(frame, size, size) for frame in frames]
text_picture = picture(text, text_width, text_height)


def draw(image, w, h, above):
    x.XPutImage(display, window, gc, image[0], 0, 0, middle - w // 2, above, w, h)


def faded(turn, strength):
    draw(picture(frames[turn], size, size, strength), size, size, top)
    draw(picture(text, text_width, text_height, strength), text_width, text_height, words)
    x.XSync(display, 1)
    time.sleep(1 / 60)


turn = 0
for i in range(1, FADE):
    x.XRaiseWindow(display, window)
    turn = (turn + 1) % count
    faded(turn, i / FADE)
start = time.monotonic() - turn * 1.05 / count
while time.monotonic() - start < LONGEST and not os.path.exists(DONE):
    turn = int((time.monotonic() - start) * count / 1.05) % count
    x.XRaiseWindow(display, window)
    draw(pictures[turn], size, size, top)
    draw(text_picture, text_width, text_height, words)
    x.XSync(display, 1)
    time.sleep(1 / 60)

for i in range(FADE - 1, -1, -1):
    turn = (turn + 1) % count
    faded(turn, i / FADE)
