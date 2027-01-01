"""Writes the pictures of the spinner for the first screen, which only reads PNG files.

Usage: pictures.py FOLDER
"""

import gzip
import os
import struct
import sys
import zlib


def chunk(name, data):
    checked = name + data
    return struct.pack(">I", len(data)) + checked + struct.pack(">I", zlib.crc32(checked))


def png(grey, w, h):
    """A grey picture as a PNG file."""
    rows = b"".join(
        b"\0" + bytes(value for value in grey[y * w : y * w + w] for _ in range(3))
        for y in range(h)
    )
    header = struct.pack(">2I5B", w, h, 8, 2, 0, 0, 0)
    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", header)
        + chunk(b"IDAT", zlib.compress(rows, 9))
        + chunk(b"IEND", b"")
    )


def write(name, grey, w, h):
    with open(os.path.join(sys.argv[1], name + ".png"), "wb") as out:
        out.write(png(grey, w, h))


with gzip.open(os.path.join(os.path.dirname(__file__), "spinner.gz")) as file:
    size, count, text_width, text_height, _ = struct.unpack("<5H", file.read(10))
    for index in range(count):
        write(f"spinner-{index}", file.read(size * size), size, size)
    write("text", file.read(text_width * text_height), text_width, text_height)
