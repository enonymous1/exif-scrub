#!/usr/bin/env python3
"""Generate the fictional HEIC sample shipped in the lazy chunk.

Recipe (offline, reproducible, no real photo anywhere):
1. Draw the fictional scene (teal palette, matching the dropzone
   tile in src/lib/sample.ts) with Pillow at 160x120.
2. Encode one HEVC frame with ffmpeg/libx265.
3. Wrap the hvc1 sample as a minimal HEIF (ftyp/meta/mdat) and
   write tests/fixtures/sample-base.heic.
4. Run scripts/inject-fixture-exif.mjs, which adds the fictional
   Exif (Null Island GPS, FICTIONAL-0001, Sample Photographer),
   XMP, IPTC, and thumbnail items to make sample.heic.
5. Base64-encode sample.heic into src/lib/sample-heic.ts, a
   lazy-loaded module decoded in memory on click. A public/
   asset fetched on click would break CSP connect-src 'none'.

Usage: python3 scripts/make-heic-sample.py
Needs: Pillow, ffmpeg with libx265, Node (for the injector).
The public arrow.heic trial file is never used here: provenance
undocumented, metadata not known fictional.
"""
import base64
import struct
import subprocess
import tempfile
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
FIXTURES = ROOT / "tests" / "fixtures"
WIDTH, HEIGHT = 160, 120


def draw_scene():
    img = Image.new("RGB", (WIDTH, HEIGHT))
    draw = ImageDraw.Draw(img)
    sky_top, sky_bottom = (31, 122, 109), (168, 216, 200)
    ground_top, ground_bottom = (62, 107, 79), (44, 74, 56)
    horizon = int(HEIGHT * 0.62)
    for y in range(HEIGHT):
        if y < horizon:
            t = y / horizon
            color = tuple(
                int(a + (b - a) * t) for a, b in zip(sky_top, sky_bottom)
            )
        else:
            t = (y - horizon) / (HEIGHT - horizon)
            color = tuple(
                int(a + (b - a) * t)
                for a, b in zip(ground_top, ground_bottom)
            )
        draw.line([(0, y), (WIDTH, y)], fill=color)
    draw.ellipse(
        [WIDTH * 0.70, HEIGHT * 0.10, WIDTH * 0.86, HEIGHT * 0.26],
        fill=(255, 224, 138),
    )
    draw.polygon(
        [(0, horizon), (WIDTH * 0.30, HEIGHT * 0.30), (WIDTH * 0.55, horizon)],
        fill=(47, 93, 90),
    )
    draw.polygon(
        [(WIDTH * 0.38, horizon), (WIDTH * 0.68, HEIGHT * 0.36), (WIDTH, horizon)],
        fill=(31, 68, 66),
    )
    draw.text((5, HEIGHT - 14), "FICTIONAL SAMPLE", fill=(255, 255, 255))
    return img


def parse_boxes(data, start, end):
    boxes = []
    pos = start
    while pos + 8 <= end:
        size, typ = struct.unpack_from(">I4s", data, pos)
        if size < 8 or pos + size > end:
            raise ValueError(f"bad box at {pos}")
        boxes.append((typ, pos, pos + size))
        pos += size
    return boxes


def find_deep(data, boxes, typ):
    for box_type, start, end in boxes:
        if box_type == typ:
            return start, end
        # Container boxes that can hold stsd on the path we need.
        if box_type in (b"moov", b"trak", b"mdia", b"minf", b"stbl"):
            found = find_deep(data, parse_boxes(data, start + 8, end), typ)
            if found:
                return found
    return None


def box(typ, payload):
    return struct.pack(">I4s", len(payload) + 8, typ) + payload


def fullbox(typ, version, flags, payload):
    return box(typ, bytes([version]) + flags.to_bytes(3, "big") + payload)


def wrap_heif(mp4):
    top = parse_boxes(mp4, 0, len(mp4))
    mdat = next(b for b in top if b[0] == b"mdat")
    image_bytes = mp4[mdat[1] + 8 : mdat[2]]
    stsd = find_deep(mp4, top, b"stsd")
    if not stsd:
        raise ValueError("no stsd in ffmpeg output")
    entry_off = stsd[0] + 8 + 8  # box header + version/flags + count
    entry_size, entry_type = struct.unpack_from(">I4s", mp4, entry_off)
    if entry_type != b"hvc1":
        raise ValueError(f"expected hvc1 sample entry, got {entry_type!r}")
    hvcc = None
    for typ, start, end in parse_boxes(
        mp4, entry_off + 8 + 78, entry_off + entry_size
    ):
        if typ == b"hvcC":
            hvcc = mp4[start:end]
    if not hvcc:
        raise ValueError("no hvcC in ffmpeg output")

    hdlr = fullbox(
        b"hdlr", 0, 0, struct.pack(">I4sIII", 0, b"pict", 0, 0, 0) + b"\0"
    )
    pitm = fullbox(b"pitm", 0, 0, struct.pack(">H", 1))
    ispe = fullbox(b"ispe", 0, 0, struct.pack(">II", WIDTH, HEIGHT))
    pixi = fullbox(b"pixi", 0, 0, bytes([3, 8, 8, 8]))
    colr = box(b"colr", b"nclx" + struct.pack(">HHHB", 1, 13, 1, 0))
    ipco = box(b"ipco", hvcc + ispe + pixi + colr)
    ipma = fullbox(
        b"ipma", 0, 0, struct.pack(">I", 1) + struct.pack(">HB", 1, 4)
        + bytes([0x81, 2, 3, 4]),
    )
    iprp = box(b"iprp", ipco + ipma)
    infe = fullbox(b"infe", 2, 0, struct.pack(">HH", 1, 0) + b"hvc1\0")
    iinf = fullbox(b"iinf", 0, 0, struct.pack(">H", 1) + infe)
    ftyp = box(b"ftyp", b"heic" + struct.pack(">I", 0) + b"heic" + b"mif1" + b"miaf")

    def build(image_off):
        iloc = fullbox(
            b"iloc", 0, 0,
            bytes([0x44, 0x00]) + struct.pack(">H", 1)
            + struct.pack(">HHHI", 1, 0, 1, image_off)
            + struct.pack(">I", len(image_bytes)),
        )
        return fullbox(b"meta", 0, 0, hdlr + pitm + iloc + iinf + iprp)

    meta = build(0)
    meta = build(len(ftyp) + len(meta) + 8)
    return ftyp + meta + box(b"mdat", image_bytes)


def main():
    with tempfile.TemporaryDirectory() as tmp:
        png = Path(tmp) / "scene.png"
        mp4 = Path(tmp) / "scene.mp4"
        draw_scene().save(png)
        subprocess.run(
            [
                "ffmpeg", "-y", "-v", "error", "-i", str(png),
                "-frames:v", "1", "-c:v", "libx265", "-crf", "28",
                "-pix_fmt", "yuv420p", "-tag:v", "hvc1", str(mp4),
            ],
            check=True,
        )
        base = wrap_heif(mp4.read_bytes())
    (FIXTURES / "sample-base.heic").write_bytes(base)
    print(f"sample-base.heic {len(base)} B")
    subprocess.run(
        ["node", "scripts/inject-fixture-exif.mjs"], cwd=ROOT, check=True
    )
    sample = (FIXTURES / "sample.heic").read_bytes()
    encoded = base64.b64encode(sample).decode("ascii")
    lines = "\n".join(
        f'  "{encoded[i:i + 76]}" +' for i in range(0, len(encoded), 76)
    ).rstrip(" +")
    module = (
        "/**\n"
        " * Fictional HEIC sample bytes, base64 in a lazy-loaded\n"
        " * module: CSP connect-src 'none' forbids fetching a\n"
        " * same-origin asset, so the sample decodes in memory on\n"
        " * click. Generated offline by scripts/make-heic-sample.py\n"
        " * (own drawn scene, ffmpeg/libx265, fictional metadata\n"
        " * injected by scripts/inject-fixture-exif.mjs). Do not\n"
        " * hand-edit; rerun the script.\n"
        " */\n"
        "const SAMPLE_HEIC_BASE64 =\n"
        f"{lines};\n\n"
        "export function makeSampleHeic(): Uint8Array {\n"
        "  const binary = atob(SAMPLE_HEIC_BASE64);\n"
        "  const bytes = new Uint8Array(binary.length);\n"
        "  for (let i = 0; i < binary.length; i += 1) {\n"
        "    bytes[i] = binary.charCodeAt(i);\n"
        "  }\n"
        "  return bytes;\n"
        "}\n"
    )
    (ROOT / "src" / "lib" / "sample-heic.ts").write_text(module)
    print(f"sample.heic {len(sample)} B, base64 {len(encoded)} chars")


if __name__ == "__main__":
    main()
