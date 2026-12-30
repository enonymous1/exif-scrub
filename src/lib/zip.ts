/**
 * Store-only ZIP writer (no compression: photos are already
 * compressed, deflate would buy nothing and cost a dependency).
 * Local headers, central directory, EOCD, CRC-32, UTF-8 filename
 * flag, DOS timestamps clamped to 1980-2107. No ZIP64: entries or
 * totals at the 4 GB format bound, or over 65,535 entries, stop
 * with an explanation instead of truncating silently.
 */

export interface ZipEntry {
  name: string;
  data: Uint8Array;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of data) {
    crc = (CRC_TABLE[(crc ^ byte) & 0xff] as number) ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export function dosDateTime(date: Date): { time: number; day: number } {
  const year = Math.min(2107, Math.max(1980, date.getFullYear()));
  const month = year === 1980 && date.getFullYear() < 1980 ? 1 : date.getMonth() + 1;
  const dayOfMonth = year === 1980 && date.getFullYear() < 1980 ? 1 : date.getDate();
  const time =
    (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2);
  const day = ((year - 1980) << 9) | (month << 5) | dayOfMonth;
  return { time, day };
}

const MAX_ENTRIES = 65535;
const MAX_SIZE = 0xffffffff;

export function assertZipLimits(entries: ZipEntry[]): void {
  if (entries.length > MAX_ENTRIES) {
    throw new Error(
      `ZIP without ZIP64 holds at most ${MAX_ENTRIES} files; this batch has ${entries.length}. Split it into smaller batches.`,
    );
  }
  let total = 0;
  for (const entry of entries) {
    if (entry.data.length >= MAX_SIZE) {
      throw new Error(
        `${entry.name} is at the 4 GB ZIP format bound; exif-scrub does not write ZIP64. Clean it individually instead.`,
      );
    }
    total += entry.data.length;
    if (total >= MAX_SIZE) {
      throw new Error(
        "This batch reaches the 4 GB ZIP format bound; exif-scrub does not write ZIP64. Split it into smaller batches.",
      );
    }
  }
}

/** Returns Blob-ready parts so no single giant array is assembled. */
export function buildZipParts(entries: ZipEntry[], date = new Date()): Uint8Array[] {
  assertZipLimits(entries);
  const encoder = new TextEncoder();
  const { time, day } = dosDateTime(date);
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.name);
    const crc = crc32(entry.data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true); // version needed
    local.setUint16(6, 0x0800, true); // UTF-8 filename flag
    local.setUint16(8, 0, true); // store
    local.setUint16(10, time, true);
    local.setUint16(12, day, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, entry.data.length, true);
    local.setUint32(22, entry.data.length, true);
    local.setUint16(26, nameBytes.length, true);
    local.setUint16(28, 0, true);
    parts.push(new Uint8Array(local.buffer), nameBytes, entry.data);

    const dir = new DataView(new ArrayBuffer(46));
    dir.setUint32(0, 0x02014b50, true);
    dir.setUint16(4, 20, true); // version made by
    dir.setUint16(6, 20, true);
    dir.setUint16(8, 0x0800, true);
    dir.setUint16(10, 0, true);
    dir.setUint16(12, time, true);
    dir.setUint16(14, day, true);
    dir.setUint32(16, crc, true);
    dir.setUint32(20, entry.data.length, true);
    dir.setUint32(24, entry.data.length, true);
    dir.setUint16(28, nameBytes.length, true);
    dir.setUint32(38, 0x81a40000, true); // regular file 0644
    dir.setUint32(42, offset, true);
    central.push(new Uint8Array(dir.buffer), nameBytes);
    offset += 30 + nameBytes.length + entry.data.length;
  }

  const centralSize = central.reduce((sum, part) => sum + part.length, 0);
  const eocd = new DataView(new ArrayBuffer(22));
  eocd.setUint32(0, 0x06054b50, true);
  eocd.setUint16(8, entries.length, true);
  eocd.setUint16(10, entries.length, true);
  eocd.setUint32(12, centralSize, true);
  eocd.setUint32(16, offset, true);
  return [...parts, ...central, new Uint8Array(eocd.buffer)];
}
