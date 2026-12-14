#!/usr/bin/env python3
"""Generate the synthetic test fixtures (base images only).

No real photos anywhere in this repo: every fixture is drawn here and
carries only fictional metadata (injected by inject-fixture-exif.mjs).

Usage: npm run fixtures   (runs this, then the EXIF injector)
"""
from pathlib import Path

from PIL import Image, ImageDraw, PngImagePlugin

ROOT = Path(__file__).resolve().parent.parent
FIXTURES = ROOT / "tests" / "fixtures"
FIXTURES.mkdir(parents=True, exist_ok=True)


def draw_scene(width=800, height=600):
    """A simple gradient landscape so previews/screenshots look like a photo."""
    img = Image.new("RGB", (width, height))
    draw = ImageDraw.Draw(img)
    for y in range(height):
        t = y / height
        if t < 0.62:  # sky
            r = int(70 + 90 * t)
            g = int(130 + 70 * t)
            b = int(200 - 40 * t)
        else:  # ground
            r = int(60 + 40 * (t - 0.62))
            g = int(120 - 30 * (t - 0.62))
            b = int(60)
        draw.line([(0, y), (width, y)], fill=(r, g, b))
    # sun
    draw.ellipse([width * 0.72, height * 0.10, width * 0.84, height * 0.26],
                 fill=(250, 214, 110))
    # mountains
    draw.polygon([(0, height * 0.62), (width * 0.30, height * 0.30),
                  (width * 0.55, height * 0.62)], fill=(74, 92, 120))
    draw.polygon([(width * 0.38, height * 0.62), (width * 0.68, height * 0.36),
                  (width, height * 0.62)], fill=(56, 74, 102))
    draw.text((24, height - 40), "FICTIONAL SAMPLE", fill=(255, 255, 255))
    return img


def main():
    scene = draw_scene()
    scene.save(FIXTURES / "sample-base.jpg", quality=90)

    thumb = draw_scene(160, 120)
    thumb.save(FIXTURES / "sample-thumb.jpg", quality=80)

    # PNG with text chunks (author/software/comment) to strip.
    png = draw_scene(400, 300)
    info = PngImagePlugin.PngInfo()
    info.add_text("Author", "Sample Photographer")
    info.add_text("Software", "Sample Editor 1.0")
    info.add_text("Comment", "Fictional PNG comment")
    info.add_text("Creation Time", "2026:01:02 03:04:05")
    png.save(FIXTURES / "sample.png", pnginfo=info)

    # WebP base; EXIF injected by the Node script (chunk surgery).
    webp = draw_scene(400, 300)
    webp.save(FIXTURES / "sample-base.webp", quality=85)

    # A metadata-free JPEG (the pasted-screenshot case).
    plain = Image.new("RGB", (320, 240), (240, 240, 240))
    plain.save(FIXTURES / "plain.jpg", quality=90)

    print("fixtures written to", FIXTURES)


if __name__ == "__main__":
    main()
