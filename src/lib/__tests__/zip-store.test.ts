import { describe, expect, it } from "vitest";
import { crc32, createZip, dosDateTime } from "../zip-store";

/** Read entries back through the central directory, as an unzip tool would. */
function readZip(zip: Uint8Array): { name: string; data: Uint8Array }[] {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  const eocd = zip.length - 22;
  expect(view.getUint32(eocd, true)).toBe(0x06054b50);
  const count = view.getUint16(eocd + 10, true);
  let p = view.getUint32(eocd + 16, true);
  const out: { name: string; data: Uint8Array }[] = [];
  for (let i = 0; i < count; i++) {
    expect(view.getUint32(p, true)).toBe(0x02014b50);
    const crc = view.getUint32(p + 16, true);
    const size = view.getUint32(p + 24, true);
    const nameLen = view.getUint16(p + 28, true);
    const offset = view.getUint32(p + 42, true);
    const name = new TextDecoder().decode(
      zip.subarray(p + 46, p + 46 + nameLen),
    );
    expect(view.getUint32(offset, true)).toBe(0x04034b50);
    const localNameLen = view.getUint16(offset + 26, true);
    const start = offset + 30 + localNameLen;
    const data = zip.subarray(start, start + size);
    expect(crc32(data)).toBe(crc);
    out.push({ name, data });
    p += 46 + nameLen;
  }
  return out;
}

describe("crc32", () => {
  it("matches the standard check value", () => {
    expect(crc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926);
    expect(crc32(new Uint8Array())).toBe(0);
  });
});

describe("dosDateTime", () => {
  it("packs local date and time", () => {
    const { date, time } = dosDateTime(new Date(2026, 11, 9, 14, 30, 59));
    expect(date).toBe(((2026 - 1980) << 9) | (12 << 5) | 9);
    expect(time).toBe((14 << 11) | (30 << 5) | 29);
  });
});

describe("createZip", () => {
  const modified = new Date(2026, 11, 9, 10, 0, 0);

  it("round-trips several entries, including a UTF-8 name", () => {
    const entries = [
      { name: "pack.pdf", data: new Uint8Array([37, 80, 68, 70]) },
      { name: "pack.xlsx", data: new TextEncoder().encode("PK fake") },
      { name: "नोट.txt", data: new TextEncoder().encode("note") },
    ];
    const read = readZip(createZip(entries, modified));
    expect(read.map((e) => e.name)).toEqual(entries.map((e) => e.name));
    read.forEach((e, i) => expect([...e.data]).toEqual([...entries[i].data]));
  });

  it("writes an empty archive", () => {
    expect(readZip(createZip([], modified))).toEqual([]);
  });

  it("rejects duplicate and unsafe names", () => {
    const d = new Uint8Array([1]);
    expect(() =>
      createZip(
        [
          { name: "a", data: d },
          { name: "a", data: d },
        ],
        modified,
      ),
    ).toThrow(/Duplicate/);
    expect(() => createZip([{ name: "../x", data: d }], modified)).toThrow(
      /Unsafe/,
    );
  });
});
