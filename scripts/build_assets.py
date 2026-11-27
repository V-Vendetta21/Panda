"""Derive Panda's runtime art from the supplied Stickified drawing.

Input:  assets/source/Chibi Panda Smirk Sticker.png  (the original, untouched)
Output:
  src/renderer/src/assets/panda.png          cleaned, trimmed default pose (transparent)
  src/renderer/src/assets/panda-base.png     same pose with the pupils painted as eye patch
  src/renderer/src/assets/panda-pupils.png   pupils only (layered on top for blinking)
  src/renderer/src/assets/rig.json           pupil box, used as the blink pivot
  build/icon.png, build/icon.ico             app / installer icon
  build/installer-sidebar.bmp, -header.bmp   NSIS installer artwork
  resources/tray.png, tray@2x.png, tray.ico  tray icon (16 / 32 px, multi-size .ico for Windows)
  resources/icon.png                         window icon

Requires Pillow.  Run:  python scripts/build_assets.py
Everything it produces is committed, so this only needs re-running if the art changes.
"""

from __future__ import annotations

import json
from pathlib import Path

from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "assets" / "source" / "Chibi Panda Smirk Sticker.png"
OUT_ART = ROOT / "src" / "renderer" / "src" / "assets"
OUT_BUILD = ROOT / "build"
OUT_RES = ROOT / "resources"

SPRITE_WIDTH = 512  # runtime sprite is shown at ~110 px, so this covers 4x displays
HALO_CUTOFF = 12  # alpha below this is paper fringe / compression noise


def clean(im: Image.Image) -> Image.Image:
    """Drop the faint fringe outside the silhouette, make the body fully opaque, trim."""
    im = im.convert("RGBA")
    r, g, b, a = im.split()
    # Inside the marker outline the source is ~253 alpha; snap it to 255 so the
    # cream face never lets the desktop show through. Keep the soft anti-aliased edge.
    a = a.point(lambda v: 0 if v < HALO_CUTOFF else (255 if v >= 245 else v))
    im = Image.merge("RGBA", (r, g, b, a))
    box = a.getbbox()
    assert box, "source art is empty"
    pad = 6
    box = (max(0, box[0] - pad), max(0, box[1] - pad), min(im.width, box[2] + pad), min(im.height, box[3] + pad))
    return im.crop(box)


def is_pupil(px) -> bool:
    r, g, b, a = px
    return a > 200 and r < 32 and g < 32 and b < 44


def split_pupils(im: Image.Image):
    """Separate the two dark pupils from the eye patches so they can blink.

    Returns (base, pupils, bbox). base + pupils composited == the original pose.
    """
    w, h = im.size
    px = im.load()
    # Pupils live in the middle band of the face. Find the two biggest dark blobs there.
    y0, y1 = int(h * 0.40), int(h * 0.72)
    x0, x1 = int(w * 0.25), int(w * 0.75)
    dark = {(x, y) for y in range(y0, y1) for x in range(x0, x1) if is_pupil(px[x, y])}
    seen, comps = set(), []
    for p in dark:
        if p in seen:
            continue
        stack, comp = [p], []
        seen.add(p)
        while stack:
            q = stack.pop()
            comp.append(q)
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                n = (q[0] + dx, q[1] + dy)
                if n in dark and n not in seen:
                    seen.add(n)
                    stack.append(n)
        comps.append(comp)
    comps.sort(key=len, reverse=True)
    pupils_px = comps[0] + comps[1]
    assert len(comps[1]) > 1000, "could not find both pupils"

    core = Image.new("L", im.size, 0)
    cpx = core.load()
    for x, y in pupils_px:
        cpx[x, y] = 255
    # Grow the mask a little so the anti-aliased rim travels with the pupil.
    region = core.filter(ImageFilter.MaxFilter(7))

    pupil_rgb = (25, 26, 35)
    lum = lambda c: 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]
    lp = lum(pupil_rgb)

    base = im.copy()
    pupils = Image.new("RGBA", im.size, (0, 0, 0, 0))
    bpx, ppx, rpx = base.load(), pupils.load(), region.load()
    xs = [p[0] for p in pupils_px]
    ys = [p[1] for p in pupils_px]
    for y in range(min(ys) - 4, max(ys) + 5):
        x = min(xs) - 4
        while x < max(xs) + 5:
            if not rpx[x, y]:
                x += 1
                continue
            # A horizontal run of pupil pixels: fill it by blending the patch colour
            # found just left and right of the run, so the patch shading continues.
            start = x
            while rpx[x, y]:
                x += 1
            end = x  # exclusive
            left = px[start - 2, y][:3]
            right = px[end + 1, y][:3]
            for i in range(start, end):
                f = (i - start + 0.5) / (end - start)
                fill = tuple(round(left[k] * (1 - f) + right[k] * f) for k in range(3))
                c = px[i, y]
                t = max(0.0, min(1.0, (lum(fill) - lum(c)) / max(1.0, lum(fill) - lp)))
                bpx[i, y] = (*fill, c[3])
                ppx[i, y] = (*pupil_rgb, int(round(t * 255)))
    bbox = (min(xs), min(ys), max(xs) + 1, max(ys) + 1)
    return base, pupils, bbox


def square(im: Image.Image, size: int, margin: float = 0.04) -> Image.Image:
    inner = int(size * (1 - 2 * margin))
    scale = inner / max(im.size)
    resized = im.resize((max(1, round(im.width * scale)), max(1, round(im.height * scale))), Image.LANCZOS)
    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    canvas.paste(resized, ((size - resized.width) // 2, (size - resized.height) // 2), resized)
    return canvas


def small_icon(im: Image.Image, size: int) -> Image.Image:
    """Tiny sizes: no margin, slight sharpen so the eyes and smirk survive."""
    icon = square(im, size, margin=0.0)
    if size <= 32:
        icon = icon.filter(ImageFilter.UnsharpMask(radius=0.6, percent=80, threshold=1))
    return icon


def installer_bitmaps(full: Image.Image) -> None:
    """Sidebar (welcome/finish pages) and header bitmaps for the NSIS installer: 24-bit BMP."""
    cream = (246, 236, 229)
    ink = (42, 44, 59)
    side = Image.new("RGB", (164, 314), cream)
    panda = square(full, 132, margin=0.0)
    side.paste(panda, ((164 - 132) // 2, 314 - 132 - 34), panda)
    # a bamboo-green baseline, like the panel's primary button
    for y in range(314 - 26, 314 - 22):
        for x in range(20, 144):
            side.putpixel((x, y), (85, 116, 70))
    for y in range(0, 314):
        side.putpixel((163, y), ink)
    side.save(OUT_BUILD / "installer-sidebar.bmp")
    header = Image.new("RGB", (150, 57), cream)
    small = square(full, 49, margin=0.0)
    header.paste(small, (150 - 49 - 6, 4), small)
    header.save(OUT_BUILD / "installer-header.bmp")


def main() -> None:
    for d in (OUT_ART, OUT_BUILD, OUT_RES):
        d.mkdir(parents=True, exist_ok=True)

    src = Image.open(SRC)
    full = clean(src)
    base_full, pupils_full, pbox = split_pupils(full)

    scale = SPRITE_WIDTH / full.width
    size = (SPRITE_WIDTH, round(full.height * scale))
    for name, layer in (("panda", full), ("panda-base", base_full), ("panda-pupils", pupils_full)):
        layer.resize(size, Image.LANCZOS).save(OUT_ART / f"{name}.png", optimize=True)

    rig = {
        "width": size[0],
        "height": size[1],
        # pupil box as fractions of the sprite, used for the blink pivot
        "pupils": {
            "left": pbox[0] / full.width,
            "top": pbox[1] / full.height,
            "right": pbox[2] / full.width,
            "bottom": pbox[3] / full.height,
        },
    }
    (OUT_ART / "rig.json").write_text(json.dumps(rig, indent=2) + "\n")

    square(full, 512).save(OUT_BUILD / "icon.png", optimize=True)
    square(full, 256).save(OUT_RES / "icon.png", optimize=True)
    ico_sizes = [16, 20, 24, 32, 40, 48, 64, 128, 256]
    frames = [small_icon(full, s) for s in ico_sizes]
    frames[-1].save(OUT_BUILD / "icon.ico", sizes=[(s, s) for s in ico_sizes], append_images=frames[:-1])
    tray_sizes = [16, 20, 24, 32, 40, 48]
    tray_frames = [small_icon(full, s) for s in tray_sizes]
    tray_frames[-1].save(OUT_RES / "tray.ico", sizes=[(s, s) for s in tray_sizes], append_images=tray_frames[:-1])
    small_icon(full, 16).save(OUT_RES / "tray.png")
    installer_bitmaps(full)
    small_icon(full, 32).save(OUT_RES / "tray@2x.png")
    print("sprite", size, "pupils", pbox, "->", OUT_ART)


if __name__ == "__main__":
    main()
