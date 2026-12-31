#!/usr/bin/env python3
"""Génère les icônes PNG HoopNet sans Pillow ni delegate ImageMagick.

Le rendu est fait en suréchantillonnage puis réduit avec une moyenne de pixels.
Seuls la bibliothèque standard Python et zlib/struct sont nécessaires.
"""
from pathlib import Path
import math
import struct
import zlib

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "hoopnet"
BG = (7, 20, 26)
GREEN = (56, 217, 169)
DARK = (7, 20, 26)
FONT = {
    "H": ["10001", "10001", "10001", "11111", "10001", "10001", "10001"],
    "N": ["10001", "11001", "10101", "10011", "10001", "10001", "10001"],
}


def blend(dst, src, alpha):
    return tuple(round(a * (1 - alpha) + b * alpha) for a, b in zip(dst, src))


def segment_distance(px, py, x1, y1, x2, y2):
    dx, dy = x2 - x1, y2 - y1
    if dx == dy == 0:
        return math.hypot(px - x1, py - y1)
    t = max(0.0, min(1.0, ((px - x1) * dx + (py - y1) * dy) / (dx * dx + dy * dy)))
    return math.hypot(px - (x1 + t * dx), py - (y1 + t * dy))


def render_base(size=512, scale=2):
    n = size * scale
    pixels = bytearray(n * n * 3)
    # Coordonnées de conception dans un carré de 512 unités.
    unit = size / 512
    for y in range(n):
        py = (y + 0.5) / scale / unit
        for x in range(n):
            px = (x + 0.5) / scale / unit
            color = BG
            distance = math.hypot(px - 256, py - 256)
            if distance <= 174:
                color = GREEN
                # Courbes du basketball, discrètes sous le monogramme.
                line = min(
                    abs(py - 256), abs(px - 256),
                    segment_distance(px, py, 132, 132, 380, 380),
                    segment_distance(px, py, 132, 380, 380, 132),
                )
                if line < 5:
                    color = blend(color, DARK, 0.24)
            # Monogramme HN, dessiné avec une police bitmap 5×7.
            scale_font = 22
            text_width = 12 * scale_font
            start_x = 256 - text_width / 2
            start_y = 256 - 3.5 * scale_font
            col = int((px - start_x) // scale_font)
            row = int((py - start_y) // scale_font)
            if 0 <= row < 7 and 0 <= col < 12:
                letter = "H" if col < 6 else "N"
                local_col = col if col < 6 else col - 6
                # Une colonne de gouttière entre les deux lettres.
                if local_col < 5 and FONT[letter][row][local_col] == "1":
                    color = DARK
            i = (y * n + x) * 3
            pixels[i:i + 3] = bytes(color)
    return pixels, n


def reduce(pixels, n, target):
    if n == target:
        return pixels
    factor = n // target
    if n % target:
        raise ValueError("La taille de rendu doit être un multiple de la taille cible")
    out = bytearray(target * target * 3)
    samples = factor * factor
    for y in range(target):
        for x in range(target):
            sums = [0, 0, 0]
            for yy in range(y * factor, (y + 1) * factor):
                for xx in range(x * factor, (x + 1) * factor):
                    i = (yy * n + xx) * 3
                    for c in range(3):
                        sums[c] += pixels[i + c]
            i = (y * target + x) * 3
            out[i:i + 3] = bytes(round(v / samples) for v in sums)
    return out


def write_png(path, pixels, size):
    raw = bytearray()
    stride = size * 3
    for y in range(size):
        raw.append(0)  # filtre None
        raw.extend(pixels[y * stride:(y + 1) * stride])
    def chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xffffffff)
    png = b"\x89PNG\r\n\x1a\n"
    png += chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 2, 0, 0, 0))
    png += chunk(b"IDAT", zlib.compress(bytes(raw), 9))
    png += chunk(b"IEND", b"")
    path.write_bytes(png)


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    pixels, n = render_base()
    for name, size in (("icon-512.png", 512), ("icon-192.png", 192), ("apple-touch-icon.png", 180)):
        # 512 n'est pas divisible par 192/180 : rendre directement à ces tailles
        # avec le même suréchantillonnage plutôt que de tronquer les pixels.
        if n % size == 0:
            reduced = reduce(pixels, n, size)
        else:
            reduced, reduced_n = render_base(size=size, scale=2)
            reduced = reduce(reduced, reduced_n, size)
        write_png(OUT / name, reduced, size)
        print(f"Écrit {OUT / name}")


if __name__ == "__main__":
    main()
