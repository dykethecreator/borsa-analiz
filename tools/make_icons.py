"""Generate the PWA PNG icons without external dependencies (pure zlib PNG writer).

Usage: python tools/make_icons.py
"""
import math
import pathlib
import struct
import zlib

ROOT = pathlib.Path(__file__).resolve().parent.parent / "icons"
BG = (11, 18, 32)
GRID = (34, 48, 77)
LINE = (34, 197, 94)
# Rising price line, in unit coordinates (0..1, y down).
POINTS = [(0.18, 0.70), (0.36, 0.52), (0.50, 0.60), (0.66, 0.38), (0.82, 0.28)]


def seg_dist(px, py, ax, ay, bx, by):
    dx, dy = bx - ax, by - ay
    t = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)))
    return math.hypot(px - (ax + t * dx), py - (ay + t * dy))


def render(size, safe=1.0):
    """safe < 1 shrinks the artwork toward the centre (for maskable icons)."""
    radius = 0.22 * size if safe == 1.0 else 0  # rounded square unless maskable
    pts = [((0.5 + (x - 0.5) * safe) * size, (0.5 + (y - 0.5) * safe) * size) for x, y in POINTS]
    width = 0.055 * size * safe
    rows = []
    for y in range(size):
        row = bytearray([0])
        for x in range(size):
            cx, cy = x + 0.5, y + 0.5
            # rounded-square mask
            ex = max(radius - cx, cx - (size - radius), 0)
            ey = max(radius - cy, cy - (size - radius), 0)
            if radius and math.hypot(ex, ey) > radius:
                row += bytes((0, 0, 0, 0))
                continue
            color = BG
            gy = (cy / size - 0.5) / safe + 0.5
            if abs(gy - 0.45) < 0.004 / safe or abs(gy - 0.62) < 0.004 / safe:
                color = GRID
            d = min(seg_dist(cx, cy, *pts[i], *pts[i + 1]) for i in range(len(pts) - 1))
            if d < width / 2 + 1:
                a = max(0.0, min(1.0, width / 2 + 1 - d))
                color = tuple(round(c0 * (1 - a) + c1 * a) for c0, c1 in zip(color, LINE))
            dot = math.hypot(cx - pts[-1][0], cy - pts[-1][1])
            if dot < width * 1.1:
                color = LINE
            row += bytes((*color, 255))
        rows.append(bytes(row))
    return b"".join(rows)


def write_png(path, size, raw):
    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0))
    png += chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b"")
    path.write_bytes(png)


def main():
    ROOT.mkdir(exist_ok=True)
    for size in (192, 512):
        write_png(ROOT / f"icon-{size}.png", size, render(size))
    write_png(ROOT / "icon-maskable-512.png", 512, render(512, safe=0.72))
    print("icons written to", ROOT)


if __name__ == "__main__":
    main()
