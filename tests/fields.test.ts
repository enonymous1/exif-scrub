import { describe, expect, it } from "vitest";
import {
  classifyField,
  decimalToGps,
  editableDefForKey,
  formatValue,
  gpsToDecimal,
  keepSetForPreset,
  metadataFields,
  riskCounts,
  validateEdit,
  type MetaField,
} from "../src/lib/fields";

function field(id: string, risk: MetaField["risk"], extra: Partial<MetaField> = {}): MetaField {
  return {
    id,
    group: "Other metadata",
    name: id,
    label: id,
    value: "x",
    risk,
    riskReason: "",
    removal: { kind: "exif-tag", ifd: "0th", tag: 1 },
    ...extra,
  };
}

describe("risk classification", () => {
  it("marks GPS and serials high", () => {
    expect(classifyField("GPSLatitude", "Location (GPS)").risk).toBe("high");
    expect(classifyField("BodySerialNumber", "Camera & identity").risk).toBe("high");
    expect(classifyField("Artist", "Camera & identity").risk).toBe("high");
    expect(classifyField("MakerNote", "Camera & identity").risk).toBe("high");
    expect(classifyField("City", "XMP").risk).toBe("high");
  });

  it("marks timestamps and device details medium", () => {
    expect(classifyField("DateTimeOriginal", "Dates & software").risk).toBe("medium");
    expect(classifyField("Make", "Camera & identity").risk).toBe("medium");
    expect(classifyField("Software", "Dates & software").risk).toBe("medium");
  });

  it("marks exposure settings low", () => {
    expect(classifyField("FNumber", "Exposure & image").risk).toBe("low");
    expect(classifyField("Orientation", "Exposure & image").risk).toBe("low");
    expect(classifyField("ISOSpeedRatings", "Exposure & image").risk).toBe("low");
  });

  it("defaults unknown fields to medium, never assumed safe", () => {
    expect(classifyField("SomethingNew", "Other metadata").risk).toBe("medium");
  });
});

describe("presets", () => {
  const fields = [
    field("high1", "high"),
    field("med1", "medium"),
    field("low1", "low"),
    field("child", "high", {
      removal: { kind: "display" },
      parentId: "low1",
    }),
  ];

  it("share-safe keeps only low risk (and display children of kept parents)", () => {
    const keep = keepSetForPreset(fields, "share-safe");
    expect([...keep].sort()).toEqual(["child", "low1"]);
  });

  it("strip-all keeps nothing", () => {
    expect(keepSetForPreset(fields, "strip-all").size).toBe(0);
  });

  it("edit-only keeps everything", () => {
    expect(keepSetForPreset(fields, "edit-only").size).toBe(4);
  });
});

describe("edit validation", () => {
  it("accepts valid text, dates, and coordinates", () => {
    expect(validateEdit(editableDefForKey("exif:0th:315")!, "Jane")).toBeNull();
    expect(
      validateEdit(editableDefForKey("exif:Exif:36867")!, "2026:01:02 03:04:05"),
    ).toBeNull();
    expect(validateEdit(editableDefForKey("exif:GPS:2")!, "-33.86")).toBeNull();
    expect(validateEdit(editableDefForKey("exif:GPS:4")!, "151.21")).toBeNull();
  });

  it("rejects invalid dates and out-of-range coordinates", () => {
    expect(
      validateEdit(editableDefForKey("exif:Exif:36867")!, "2026:02:30 03:04:05"),
    ).not.toBeNull();
    expect(
      validateEdit(editableDefForKey("exif:Exif:36867")!, "2026-01-02"),
    ).not.toBeNull();
    expect(validateEdit(editableDefForKey("exif:GPS:2")!, "91")).not.toBeNull();
    expect(validateEdit(editableDefForKey("exif:GPS:4")!, "-181")).not.toBeNull();
    expect(validateEdit(editableDefForKey("exif:GPS:2")!, "north")).not.toBeNull();
  });

  it("rejects overlong and control-character text", () => {
    expect(
      validateEdit(editableDefForKey("exif:0th:315")!, "x".repeat(201)),
    ).not.toBeNull();
    expect(
      validateEdit(editableDefForKey("exif:0th:315")!, "bad\u0007name"),
    ).not.toBeNull();
  });
});

describe("GPS conversion", () => {
  it("round-trips decimal degrees through DMS rationals", () => {
    for (const [value, axis] of [
      [0, "latitude"],
      [-33.8568, "latitude"],
      [151.2153, "longitude"],
      [-0.1276, "longitude"],
    ] as const) {
      const { rationals, ref } = decimalToGps(value, axis);
      const back = gpsToDecimal(rationals, ref);
      expect(back).not.toBeNull();
      expect(Math.abs((back ?? 0) - value)).toBeLessThan(0.00001);
    }
  });

  it("sets hemisphere refs by sign", () => {
    expect(decimalToGps(-1, "latitude").ref).toBe("S");
    expect(decimalToGps(1, "latitude").ref).toBe("N");
    expect(decimalToGps(-1, "longitude").ref).toBe("W");
    expect(decimalToGps(1, "longitude").ref).toBe("E");
  });
});

describe("value formatting", () => {
  it("formats exposure, aperture, and focal length", () => {
    expect(formatValue("ExposureTime", 0.008)).toBe("1/125 s");
    expect(formatValue("FNumber", 2.8)).toBe("f/2.8");
    expect(formatValue("FocalLength", 35)).toBe("35 mm");
  });

  it("never renders binary strings raw", () => {
    const binary = "\x00\x01\x02\x03\xff\xfe\x00\x01";
    expect(formatValue("MakerNote", binary)).toContain("bytes of binary data");
  });
});

describe("honest field counting (UI/UX audit)", () => {
  const fileFact = field("width", "low", { group: "File", removal: { kind: "display" } });
  const gps = field("gps", "high");
  const xmpChild = field("city", "high", { group: "XMP", removal: { kind: "display" } });

  it("excludes basic file facts from the metadata count", () => {
    expect(metadataFields([fileFact, gps])).toHaveLength(1);
    expect(metadataFields([fileFact])).toHaveLength(0);
  });

  it("does not double-count display detail rows on JPEG", () => {
    expect(riskCounts([gps, xmpChild], "full")).toEqual({ high: 1, medium: 0, low: 0 });
  });

  it("counts display rows on strip-only/read-only formats", () => {
    expect(riskCounts([fileFact, gps, xmpChild], "strip-only")).toEqual({
      high: 2,
      medium: 0,
      low: 0,
    });
    expect(riskCounts([gps, xmpChild], "read-only").high).toBe(2);
  });
});
