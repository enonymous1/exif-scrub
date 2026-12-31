#!/usr/bin/env python3
"""Generate the synthetic test fixtures (base images only).

No real photos anywhere in this repo: every fixture is drawn here and
carries only fictional metadata (injected by inject-fixture-exif.mjs).

Usage: npm run fixtures   (runs this, then the EXIF injector)
"""
from pathlib import Path
import struct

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



# ---------------------------------------------------------------------------
# TIFF fixtures (v0.6.11). Pillow cannot write Exif/GPS sub-IFDs or
# BigTIFF, and drops Orientation, so the classic strip, tiled, and
# BigTIFF samples are assembled by the small independent builder
# below (image extents first, then directories, a different layout
# from the TypeScript rebuild it cross-checks). The JPEG-compressed
# and multi-page samples come from Pillow/libtiff. Every value is
# fictional; GPS is Null Island (0, 0).
# ---------------------------------------------------------------------------

TIFF_XMP = (
    b'<x:xmpmeta xmlns:x="adobe:ns:meta/">'
    b'<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">'
    b'<rdf:Description rdf:about="" '
    b'xmlns:dc="http://purl.org/dc/elements/1.1/" '
    b'xmlns:photoshop="http://ns.adobe.com/photoshop/1.0/" '
    b'xmlns:xmp="http://ns.adobe.com/xap/1.0/">'
    b'<dc:creator><rdf:Seq><rdf:li>Sample Photographer</rdf:li>'
    b'</rdf:Seq></dc:creator><photoshop:City>Sample City</photoshop:City>'
    b'<photoshop:Country>Fictionaland</photoshop:Country>'
    b'<xmp:CreateDate>2026-01-02T03:04:05</xmp:CreateDate>'
    b'</rdf:Description></rdf:RDF></x:xmpmeta>'
)


def _iptc_dataset(dataset, value):
    data = value.encode("ascii")
    return bytes([0x1C, 0x02, dataset, 0, len(data)]) + data


TIFF_IPTC = (
    _iptc_dataset(120, "Fictional IPTC caption")
    + _iptc_dataset(80, "Sample Photographer")
    + _iptc_dataset(90, "Sample City")
)


def _photoshop_irb():
    # One 8BIM resource: 0x0404 carries the IPTC block.
    out = (
        b"8BIM" + struct.pack(">H", 0x0404) + b"\x00\x00"
        + struct.pack(">I", len(TIFF_IPTC)) + TIFF_IPTC
    )
    return out + (b"\x00" if len(TIFF_IPTC) % 2 else b"")


def _minimal_icc():
    profile = bytearray(132)
    struct.pack_into(">I", profile, 0, 132)
    profile[36:40] = b"acsp"
    return bytes(profile)


def _scene_bytes(width, height):
    return draw_scene(width, height).tobytes()


class _TiffBuilder:
    """Minimal classic TIFF assembler for fixtures (both byte orders)."""

    def __init__(self, little_endian=True):
        self.e = "<" if little_endian else ">"
        self.extents = []  # image/thumbnail byte blocks, in file order
        self.ifds = []  # (entries, ) entries: (tag, type, count, data)
        self.extent_tags = {}  # (ifd_index, tag) -> extent indexes

    def add_extent(self, data):
        self.extents.append(data)
        return len(self.extents) - 1

    def pack(self, fmt, *values):
        return struct.pack(self.e + fmt, *values)

    def ascii(self, text):
        data = text.encode("ascii") + b"\x00"
        return (2, len(data), data)

    def shorts(self, *values):
        return (3, len(values), self.pack("%dH" % len(values), *values))

    def longs(self, *values):
        return (4, len(values), self.pack("%dI" % len(values), *values))

    def rationals(self, *pairs):
        flat = [part for pair in pairs for part in pair]
        return (5, len(pairs), self.pack("%dI" % len(flat), *flat))

    def blob(self, type_id, data):
        return (type_id, len(data), data)

    def build(self, ifds, pointer_tags):
        """ifds: list of entry lists; pointer_tags maps (ifd, tag) to
        the target ifd index. Extent-valued tags are pre-registered
        in self.extent_tags as (ifd_index, tag) -> [extent indexes]
        and emitted as LONG offset arrays."""
        e = self.e
        # Layout: header, extents, then each directory + its values.
        extent_offsets = []
        cursor = 8
        for data in self.extents:
            cursor += cursor % 2
            extent_offsets.append(cursor)
            cursor += len(data)
        # Resolve extent offset arrays and pointers after sizing.
        resolved = []
        for index, entries in enumerate(ifds):
            out = []
            for tag, type_id, count, data in entries:
                if (index, tag) in self.extent_tags:
                    offsets = [
                        extent_offsets[i]
                        for i in self.extent_tags[(index, tag)]
                    ]
                    type_id, count, data = self.longs(*offsets)
                out.append([tag, type_id, count, data])
            for (p_ifd, p_tag), target in pointer_tags.items():
                if p_ifd == index:
                    out.append([p_tag, 4, 1, None, target])
            out.sort(key=lambda entry: entry[0])
            resolved.append(out)
        ifd_offsets = []
        for entries in resolved:
            cursor += cursor % 2
            ifd_offsets.append(cursor)
            cursor += 2 + len(entries) * 12 + 4
            for entry in entries:
                data = entry[3]
                if data is not None and len(data) > 4:
                    cursor += len(data) + (len(data) % 2)
        buf = bytearray(cursor)
        buf[0:2] = b"II" if e == "<" else b"MM"
        struct.pack_into(e + "HI", buf, 2, 42, ifd_offsets[0])
        for data, offset in zip(self.extents, extent_offsets):
            buf[offset:offset + len(data)] = data
        for index, entries in enumerate(resolved):
            base = ifd_offsets[index]
            struct.pack_into(e + "H", buf, base, len(entries))
            value_cursor = base + 2 + len(entries) * 12 + 4
            for i, entry in enumerate(entries):
                tag, type_id, count, data = entry[:4]
                if data is None:  # sub-IFD pointer
                    data = self.pack("I", ifd_offsets[entry[4]])
                at = base + 2 + i * 12
                struct.pack_into(e + "HHI", buf, at, tag, type_id, count)
                if len(data) <= 4:
                    buf[at + 8:at + 8 + len(data)] = data
                else:
                    struct.pack_into(e + "I", buf, at + 8, value_cursor)
                    buf[value_cursor:value_cursor + len(data)] = data
                    value_cursor += len(data) + (len(data) % 2)
            struct.pack_into(
                e + "I", buf, base + 2 + len(entries) * 12, 0)
        return bytes(buf)


def make_sample_tiff():
    """Classic LE strips, full metadata spread, JPEG thumbnail pair."""
    width, height, rows = 120, 90, 45
    pixels = _scene_bytes(width, height)
    strip_len = width * rows * 3
    builder = _TiffBuilder(little_endian=True)
    strips = [
        builder.add_extent(pixels[:strip_len]),
        builder.add_extent(pixels[strip_len:]),
    ]
    thumb = (FIXTURES / "sample-thumb.jpg").read_bytes()
    thumb_index = builder.add_extent(thumb)
    builder.extent_tags[(0, 273)] = strips
    builder.extent_tags[(0, 513)] = [thumb_index]
    b = builder
    ifd0 = [
        (256, *b.longs(width)), (257, *b.longs(height)),
        (258, *b.shorts(8, 8, 8)), (259, *b.shorts(1)),
        (262, *b.shorts(2)),
        (270, *b.ascii("Fictional TIFF description")),
        (271, *b.ascii("SampleCam")),
        (272, *b.ascii("SampleCam X100 (fictional)")),
        (273, 4, 2, b""),
        (274, *b.shorts(1)), (277, *b.shorts(3)),
        (278, *b.longs(rows)),
        (279, *b.longs(strip_len, len(pixels) - strip_len)),
        (282, *b.rationals((300, 1))), (283, *b.rationals((300, 1))),
        (284, *b.shorts(1)), (296, *b.shorts(2)),
        (305, *b.ascii("Sample Editor 1.0")),
        (306, *b.ascii("2026:01:02 03:04:05")),
        (315, *b.ascii("Sample Photographer")),
        (316, *b.ascii("Sample Workstation")),
        (33432, *b.ascii("Copyright Sample Photographer (fictional)")),
        (513, 4, 1, b""), (514, *b.longs(len(thumb))),
        (700, *b.blob(1, TIFF_XMP)),
        (33723, *b.blob(7, TIFF_IPTC)),
        (34377, *b.blob(1, _photoshop_irb())),
        (34675, *b.blob(7, _minimal_icc())),
    ]
    exif = [
        (33434, *b.rationals((1, 125))), (33437, *b.rationals((28, 10))),
        (34855, *b.shorts(200)),
        (36867, *b.ascii("2026:01:02 03:04:05")),
        (36868, *b.ascii("2026:01:02 03:04:06")),
        (37386, *b.rationals((35, 1))),
        (37500, *b.blob(7, b"FICTIONAL-MAKERNOTE-DATA")),
        (37510, *b.blob(7, b"ASCII\x00\x00\x00Fictional user comment")),
        (40961, *b.shorts(1)), (40962, *b.shorts(width)),
        (40963, *b.shorts(height)),
        (42016, *b.ascii("FICTIONAL-UNIQUE-ID-0001")),
        (42032, *b.ascii("Sample Photographer")),
        (42033, *b.ascii("FICTIONAL-0001")),
        (42035, *b.ascii("SampleLens")),
        (42036, *b.ascii("SampleLens 35mm f/2.8 (fictional)")),
        (42037, *b.ascii("FICTIONAL-LENS-0002")),
    ]
    gps = [
        (0, *b.blob(1, bytes([2, 3, 0, 0]))),
        (1, *b.ascii("N")),
        (2, *b.rationals((0, 1), (0, 1), (0, 1))),
        (3, *b.ascii("E")),
        (4, *b.rationals((0, 1), (0, 1), (0, 1))),
        (5, *b.blob(1, bytes([0]))),
        (6, *b.rationals((15, 1))),
        (29, *b.ascii("2026:01:02")),
    ]
    data = builder.build([ifd0, exif, gps], {(0, 34665): 1, (0, 34853): 2})
    (FIXTURES / "sample.tif").write_bytes(data)
    print("sample.tif", len(data), "B")


def make_tiled_tiff():
    """Classic BE tiles, so byte order and tile remapping are proven."""
    width, height, tile = 96, 64, 32
    scene = draw_scene(width, height)
    builder = _TiffBuilder(little_endian=False)
    tiles = []
    for ty in range(0, height, tile):
        for tx in range(0, width, tile):
            block = scene.crop((tx, ty, tx + tile, ty + tile)).tobytes()
            tiles.append(builder.add_extent(block))
    builder.extent_tags[(0, 324)] = tiles
    b = builder
    ifd0 = [
        (256, *b.longs(width)), (257, *b.longs(height)),
        (258, *b.shorts(8, 8, 8)), (259, *b.shorts(1)),
        (262, *b.shorts(2)),
        (271, *b.ascii("SampleCam")), (274, *b.shorts(1)),
        (277, *b.shorts(3)), (284, *b.shorts(1)),
        (296, *b.shorts(2)),
        (305, *b.ascii("Sample Editor 1.0")),
        (306, *b.ascii("2026:01:02 03:04:05")),
        (315, *b.ascii("Sample Photographer")),
        (322, *b.longs(tile)), (323, *b.longs(tile)),
        (324, 4, len(tiles), b""),
        (325, *b.longs(*[tile * tile * 3] * len(tiles))),
        (700, *b.blob(1, TIFF_XMP)),
    ]
    data = builder.build([ifd0], {})
    (FIXTURES / "sample-tiled.tif").write_bytes(data)
    print("sample-tiled.tif", len(data), "B")


def make_bigtiff():
    """BigTIFF (magic 43) LE sample: detected, listed, read-only."""
    width, height = 32, 24
    pixels = _scene_bytes(width, height)
    strip_offset = 16
    ifd_offset = strip_offset + len(pixels)
    entries = [
        (256, 4, 1, width), (257, 4, 1, height),
        (258, 3, 3, (8, 8, 8)), (259, 3, 1, 1), (262, 3, 1, 2),
        (273, 4, 1, strip_offset), (277, 3, 1, 3),
        (278, 4, 1, height), (279, 4, 1, len(pixels)),
        (305, 2, None, b"Sample Editor 1.0\x00"),
        (306, 2, None, b"2026:01:02 03:04:05\x00"),
        (315, 2, None, b"Sample Photographer\x00"),
        (700, 1, None, TIFF_XMP),
    ]
    entries.sort(key=lambda entry: entry[0])
    external_at = ifd_offset + 8 + len(entries) * 20 + 8
    out = bytearray()
    out += b"II" + struct.pack("<HHHQ", 43, 8, 0, ifd_offset)
    out += pixels
    out += struct.pack("<Q", len(entries))
    external = bytearray()
    for tag, type_id, count, value in entries:
        if isinstance(value, bytes):
            count = len(value)
            if len(value) <= 8:
                inline = value.ljust(8, b"\x00")
                out += struct.pack("<HHQ", tag, type_id, count) + inline
            else:
                offset = external_at + len(external)
                out += struct.pack("<HHQQ", tag, type_id, count, offset)
                external += value
                if len(value) % 2:
                    external += b"\x00"
        elif isinstance(value, tuple):
            inline = struct.pack("<HHH", *value).ljust(8, b"\x00")
            out += struct.pack("<HHQ", tag, type_id, count) + inline
        elif type_id == 3:
            inline = struct.pack("<H", value).ljust(8, b"\x00")
            out += struct.pack("<HHQ", tag, type_id, count) + inline
        else:
            inline = struct.pack("<I", value).ljust(8, b"\x00")
            out += struct.pack("<HHQ", tag, type_id, count) + inline
    out += struct.pack("<Q", 0)
    out += external
    (FIXTURES / "sample-bigtiff.tif").write_bytes(bytes(out))
    print("sample-bigtiff.tif", len(out), "B")


def make_pillow_tiffs():
    """JPEG-compressed TIFF and multi-page TIFF via Pillow/libtiff."""
    scene = draw_scene(160, 120)
    info = {
        270: "Fictional TIFF description",
        271: "SampleCam",
        305: "Sample Editor 1.0",
        306: "2026:01:02 03:04:05",
        315: "Sample Photographer",
        33432: "Copyright Sample Photographer",
        700: TIFF_XMP,
        33723: TIFF_IPTC,
        34675: _minimal_icc(),
    }
    scene.save(FIXTURES / "sample-jpeg.tif", compression="jpeg",
               quality=85, tiffinfo=info)
    page = draw_scene(64, 48)
    page.save(FIXTURES / "sample-multipage.tif", save_all=True,
              append_images=[page], compression="tiff_lzw",
              tiffinfo={315: "Sample Photographer",
                        305: "Sample Editor 1.0",
                        306: "2026:01:02 03:04:05"})
    print("sample-jpeg.tif + sample-multipage.tif written")


def make_sample_tiffs():
    make_sample_tiff()
    make_tiled_tiff()
    make_bigtiff()
    make_pillow_tiffs()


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
    make_sample_tiffs()

    print("fixtures written to", FIXTURES)


if __name__ == "__main__":
    main()
