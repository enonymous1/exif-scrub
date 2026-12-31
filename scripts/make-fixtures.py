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


def sub_blocks(payload):
    """GIF data sub-blocks: 255-byte length-prefixed runs, 0 ends."""
    out = bytearray()
    for start in range(0, len(payload), 255):
        chunk = payload[start:start + 255]
        out.append(len(chunk))
        out.extend(chunk)
    out.append(0)
    return bytes(out)


def application_extension(identifier, payload):
    """GIF application extension: 11-byte identifier, then payload."""
    assert len(identifier) == 11
    return b"\x21\xff" + sub_blocks(identifier)[:-1] + sub_blocks(payload)


def make_sample_gif():
    """Animated fictional GIF with planted metadata extensions.

    Three frames with distinct delays and an infinite NETSCAPE loop
    (structural, must survive stripping), a comment extension from
    Pillow, plus XMP and unknown application extensions spliced in
    before the trailer (metadata, must be stripped).
    """
    frames = []
    for index, color in enumerate([(70, 130, 200), (90, 160, 90), (220, 160, 80)]):
        frame = Image.new("RGB", (120, 90), color)
        draw = ImageDraw.Draw(frame)
        draw.ellipse([20 + index * 20, 20, 60 + index * 20, 60],
                     fill=(250, 214, 110))
        draw.text((8, 70), "FICTIONAL", fill=(255, 255, 255))
        frames.append(frame)
    path = FIXTURES / "sample.gif"
    frames[0].save(
        path,
        save_all=True,
        append_images=frames[1:],
        duration=[200, 300, 400],
        loop=0,
        comment=b"Fictional GIF comment",
    )
    data = path.read_bytes()
    assert data[-1:] == b"\x3b"
    xmp = (
        b'<x:xmpmeta xmlns:x="adobe:ns:meta/">'
        b'<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">'
        b'<rdf:Description rdf:about="" '
        b'xmlns:dc="http://purl.org/dc/elements/1.1/">'
        b"<dc:creator><rdf:Seq><rdf:li>Sample Photographer</rdf:li>"
        b"</rdf:Seq></dc:creator></rdf:Description></rdf:RDF></x:xmpmeta>"
    )
    planted = (
        application_extension(b"XMP DataXMP", xmp)
        + application_extension(b"FICTIONAL01", b"Fictional unknown payload")
    )
    path.write_bytes(data[:-1] + planted + data[-1:])


def main():
    scene = draw_scene()
    scene.save(FIXTURES / "sample-base.jpg", quality=90)

    thumb = draw_scene(160, 120)
    thumb.save(FIXTURES / "sample-thumb.jpg", quality=80)

    # PNG with the full metadata spread (v0.6.6): duplicate Author
    # text chunks, editable iTXt Description, compressed zTXt, and
    # an XMP iTXt packet. The Node injector adds eXIf, tIME, iCCP,
    # and an unknown ancillary chunk.
    png = draw_scene(400, 300)
    info = PngImagePlugin.PngInfo()
    info.add_text("Author", "Sample Photographer")
    info.add_text("Author", "Second Sample Author")
    info.add_text("Software", "Sample Editor 1.0")
    info.add_text("Comment", "Fictional PNG comment")
    info.add_text("Creation Time", "2026:01:02 03:04:05")
    info.add_itxt("Description", "Fictional PNG description")
    info.add_text("Warning", "Fictional compressed warning", zip=True)
    info.add_itxt(
        "XML:com.adobe.xmp",
        "<x:xmpmeta xmlns:x=\"adobe:ns:meta/\">"
        "<rdf:RDF xmlns:rdf=\"http://www.w3.org/1999/02/22-rdf-syntax-ns#\">"
        "<rdf:Description rdf:about=\"\" "
        "xmlns:dc=\"http://purl.org/dc/elements/1.1/\">"
        "<dc:creator><rdf:Seq><rdf:li>Sample Photographer</rdf:li>"
        "</rdf:Seq></dc:creator></rdf:Description></rdf:RDF></x:xmpmeta>",
    )
    png.save(FIXTURES / "sample.png", pnginfo=info)

    # APNG variant: three frames, structural acTL/fcTL/fdAT chunks
    # the export must preserve; injector plants Author text + eXIf.
    frames = []
    for index, color in enumerate([(70, 130, 200), (90, 160, 90), (220, 160, 80)]):
        frame = Image.new("RGB", (120, 90), color)
        draw = ImageDraw.Draw(frame)
        draw.ellipse([20 + index * 20, 20, 60 + index * 20, 60],
                     fill=(250, 214, 110))
        draw.text((8, 70), "FICTIONAL", fill=(255, 255, 255))
        frames.append(frame)
    frames[0].save(
        FIXTURES / "sample-apng.png",
        save_all=True,
        append_images=frames[1:],
        duration=[200, 300, 400],
        loop=0,
    )

    # WebP base; EXIF/XMP/ICCP/unknown chunks injected by the Node
    # script (chunk surgery) for the extended sample.
    webp = draw_scene(400, 300)
    webp.save(FIXTURES / "sample-base.webp", quality=85)

    # Simple lossless WebP (VP8L only, no VP8X, alpha used): the
    # Add-a-field path must synthesize a VP8X header from the
    # bitstream dimensions and set the alpha flag.
    simple = draw_scene(160, 120).convert("RGBA")
    simple.putalpha(200)
    simple.save(FIXTURES / "sample-simple.webp", lossless=True)

    # Animated WebP base; the Node script plants EXIF + XMP after
    # the frames. Three frames, distinct durations, infinite loop.
    frames = []
    for index, color in enumerate([(70, 130, 200), (90, 160, 90), (220, 160, 80)]):
        frame = Image.new("RGB", (120, 90), color)
        draw = ImageDraw.Draw(frame)
        draw.ellipse([20 + index * 20, 20, 60 + index * 20, 60],
                     fill=(250, 214, 110))
        draw.text((8, 70), "FICTIONAL", fill=(255, 255, 255))
        frames.append(frame)
    frames[0].save(
        FIXTURES / "sample-animated.webp",
        save_all=True,
        append_images=frames[1:],
        duration=[200, 300, 400],
        loop=0,
    )

    # A metadata-free JPEG (the pasted-screenshot case).
    plain = Image.new("RGB", (320, 240), (240, 240, 240))
    plain.save(FIXTURES / "plain.jpg", quality=90)

    make_sample_gif()

    print("fixtures written to", FIXTURES)


if __name__ == "__main__":
    main()
