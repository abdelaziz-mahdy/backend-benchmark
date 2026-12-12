"""Checks that every language logo stands out from its tile (WCAG 1.4.11).

Usage: python3 tool/logo_contrast.py            (from benchmark-app/)
Needs rsvg-convert (brew install librsvg), Pillow and numpy.

Each logo in assets/logos is drawn at 128 px. For every opaque pixel,
composited over a background, it computes the contrast ratio against that
background, and prints the share of the logo's ink at 3:1 or better: on
the page and card colours of both themes, and on the tile the dashboard
gives it (LanguageLogo in lib/widgets/calm.dart). Exits 1 when a logo's
tile share is under MIN_SHARE.
"""
import pathlib
import subprocess
import sys
import tempfile

import numpy as np
from PIL import Image

LOGOS = pathlib.Path(__file__).resolve().parent.parent / 'assets' / 'logos'
MIN_SHARE = 0.6

BACKGROUNDS = {
    'light bg': (0xF4, 0xF6, 0xF8),
    'light card': (0xFF, 0xFF, 0xFF),
    'light picked': (0xE0, 0xF0, 0xEC),
    'dark bg': (0x0E, 0x11, 0x16),
    'dark card': (0x16, 0x1A, 0x21),
    'dark picked': (0x16, 0x30, 0x2B),
}
LIGHT_TILE = (0xFF, 0xFF, 0xFF)
DARK_TILE = (0x16, 0x1A, 0x21)
# Must match LanguageLogo._darkTile.
DARK_TILED = {'cpp', 'dart', 'go', 'javascript', 'python', 'swift', 'zig'}


def luminance(rgb):
    c = rgb / 255.0
    c = np.where(c <= 0.03928, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
    return 0.2126 * c[..., 0] + 0.7152 * c[..., 1] + 0.0722 * c[..., 2]


def share(img, bg):
    alpha = img[..., 3:4] / 255.0
    ink = img[..., 3] > 127
    shown = img[..., :3] * alpha + np.array(bg) * (1 - alpha)
    a = luminance(shown)
    b = luminance(np.array(bg, dtype=float))
    ratio = (np.maximum(a, b) + 0.05) / (np.minimum(a, b) + 0.05)
    return float((ratio[ink] >= 3).mean())


def main():
    heads = [*BACKGROUNDS, 'its tile']
    print('logo'.ljust(12) + ''.join(h.rjust(14) for h in heads))
    failed = []
    with tempfile.TemporaryDirectory() as tmp:
        for svg in sorted(LOGOS.glob('*.svg')):
            png = pathlib.Path(tmp) / f'{svg.stem}.png'
            subprocess.run(
                ['rsvg-convert', '-w', '128', '-h', '128', '-o', str(png), str(svg)],
                check=True,
            )
            img = np.asarray(Image.open(png).convert('RGBA'), dtype=float)
            tile = DARK_TILE if svg.stem in DARK_TILED else LIGHT_TILE
            row = [share(img, bg) for bg in BACKGROUNDS.values()] + [share(img, tile)]
            print(svg.stem.ljust(12) + ''.join(f'{v:14.0%}' for v in row))
            if row[-1] < MIN_SHARE:
                failed.append(svg.stem)
    if failed:
        print(f'under {MIN_SHARE:.0%} on their tile: {", ".join(failed)}')
        sys.exit(1)
    print(f'every logo has at least {MIN_SHARE:.0%} of its ink at 3:1 on its tile')


main()
