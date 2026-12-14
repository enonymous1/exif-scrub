/**
 * Local types for piexifjs 1.0.6 (ships no TypeScript declarations).
 * API verified against node_modules/piexifjs/README.rst and piexif.js:
 *  - load(data): data is a binary string starting "\xff\xd8" (JPEG),
 *    "Exif" (EXIF payload), or a JPEG data URL. Returns IFD objects
 *    keyed by numeric tag, plus thumbnail binary string or null.
 *    Tags piexifjs does not know are silently omitted.
 *  - dump(exifObj): returns "Exif\0\0" + TIFF as a binary string.
 *  - TAGS[ifd][tag] = { name, type } for known tags.
 */
declare module "piexifjs" {
  export type PiexifValue =
    | string
    | number
    | number[]
    | [number, number]
    | [number, number][];

  export interface PiexifObject {
    "0th": Record<number, PiexifValue>;
    Exif: Record<number, PiexifValue>;
    GPS: Record<number, PiexifValue>;
    Interop: Record<number, PiexifValue>;
    "1st": Record<number, PiexifValue>;
    thumbnail: string | null;
  }

  export interface PiexifTagInfo {
    name: string;
    type: string;
  }

  interface Piexif {
    version: string;
    load(data: string): PiexifObject;
    dump(exifObj: Partial<PiexifObject>): string;
    insert(exif: string, jpeg: string): string;
    remove(jpeg: string): string;
    TAGS: Record<string, Record<number, PiexifTagInfo>>;
    ImageIFD: Record<string, number>;
    ExifIFD: Record<string, number>;
    GPSIFD: Record<string, number>;
    InteropIFD: Record<string, number>;
    GPSHelper: {
      degToDmsRational(deg: number): [number, number][];
      dmsRationalToDeg(dms: [number, number][], ref: string): number;
    };
  }

  const piexif: Piexif;
  export default piexif;
}
