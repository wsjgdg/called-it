"""Draw the app icon: 1024x1024, Reddit orange, the same upvote arrow the game uses.

Written as raw PNG rather than through an image library because the mark is two polygons and the
result should be pixel-exact — an icon is the one asset where "close enough" is visible at 40px.
Supersampled 3x for clean edges, then box-filtered down.
"""

import struct
import zlib

SIZE = 1024
SS = 3  # supersample factor
ORANGE = (255, 69, 0)
WHITE = (255, 255, 255)
RADIUS = 190  # corner radius, in final pixels

# The arrow from the game's own SVG, in a 20x20 box: apex, left wing, stem, right wing.
ARROW = [
    (10.0, 2.6),
    (2.4, 10.4),
    (6.6, 10.4),
    (6.6, 17.4),
    (13.4, 17.4),
    (13.4, 10.4),
    (17.6, 10.4),
]
# Scaled to fill the canvas with a little breathing room, centred.
SCALE = (SIZE * 0.74) / 20.0
OFFSET = (SIZE - 20 * SCALE) / 2


def inside_poly(x, y, poly):
    """Ray casting. The arrow is convex-ish and small, so this is plenty."""
    hit = False
    n = len(poly)
    for i in range(n):
        x1, y1 = poly[i]
        x2, y2 = poly[(i + 1) % n]
        if (y1 > y) != (y2 > y):
            xin = x1 + (y - y1) * (x2 - x1) / (y2 - y1)
            if x < xin:
                hit = not hit
    return hit


def inside_round_rect(x, y, w, h, r):
    if x < r and y < r:
        return (x - r) ** 2 + (y - r) ** 2 <= r * r
    if x > w - r and y < r:
        return (x - (w - r)) ** 2 + (y - r) ** 2 <= r * r
    if x < r and y > h - r:
        return (x - r) ** 2 + (y - (h - r)) ** 2 <= r * r
    if x > w - r and y > h - r:
        return (x - (w - r)) ** 2 + (y - (h - r)) ** 2 <= r * r
    return True


def main():
    poly = [(x * SCALE + OFFSET, y * SCALE + OFFSET) for x, y in ARROW]
    big = SIZE * SS
    r_big = RADIUS * SS

    # Accumulate in float so the downsample is a real box filter, not a nearest lookup.
    acc = [[[0.0, 0.0, 0.0, 0.0] for _ in range(SIZE)] for _ in range(SIZE)]

    for by in range(big):
        fy = (by + 0.5) / SS
        for bx in range(big):
            fx = (bx + 0.5) / SS
            if not inside_round_rect(fx, fy, SIZE, SIZE, RADIUS):
                continue
            r, g, b = WHITE if inside_poly(fx, fy, poly) else ORANGE
            cell = acc[int(fy)][int(fx)]
            cell[0] += r
            cell[1] += g
            cell[2] += b
            cell[3] += 255

    raw = bytearray()
    for y in range(SIZE):
        raw.append(0)  # PNG filter type: none
        for x in range(SIZE):
            r, g, b, a = acc[y][x]
            n = SS * SS
            if a == 0:
                raw += b"\x00\x00\x00\x00"
            else:
                # Premultiplied average back to straight alpha.
                raw += bytes(
                    (
                        int(r / n + 0.5),
                        int(g / n + 0.5),
                        int(b / n + 0.5),
                        int(a / n + 0.5),
                    )
                )

    def chunk(tag, data):
        out = struct.pack(">I", len(data)) + tag + data
        return out + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    png = b"\x89PNG\r\n\x1a\n"
    png += chunk(b"IHDR", struct.pack(">IIBBBBB", SIZE, SIZE, 8, 6, 0, 0, 0))
    png += chunk(b"IDAT", zlib.compress(bytes(raw), 9))
    png += chunk(b"IEND", b"")

    out = "public/icon.png"
    open(out, "wb").write(png)
    print(f"{out}  {len(png) / 1024:.1f} KB")


if __name__ == "__main__":
    main()
