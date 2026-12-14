import { crc32 as zlibCrc32, inflateRawSync } from "node:zlib";
import { unzipSync } from "fflate";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import {
  combineCrc32,
  crc32,
  deflateRawSyncFlush,
  updateCrc32,
  updateCrc32Portable,
  ZipBuilder,
  ZipStreamWriter,
} from "../src/archive/zip";

const METHOD_STORED = 0;
const METHOD_DEFLATE = 8;

class ChunkSink {
  readonly chunks: Uint8Array[] = [];

  async write(chunk: Uint8Array) {
    this.chunks.push(chunk);
  }

  bytes() {
    return Buffer.concat(this.chunks.map((chunk) => Buffer.from(chunk)));
  }
}

function readLocalEntries(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const entries: Array<{
    path: string;
    method: number;
    flags: number;
    crc32: number;
    compressedSize: number;
    size: number;
    payload: Uint8Array;
  }> = [];
  let offset = 0;

  while (view.getUint32(offset, true) === 0x04034b50) {
    const flags = view.getUint16(offset + 6, true);
    const method = view.getUint16(offset + 8, true);
    const pathLength = view.getUint16(offset + 26, true);
    const extraLength = view.getUint16(offset + 28, true);
    const path = new TextDecoder().decode(bytes.subarray(offset + 30, offset + 30 + pathLength));
    const dataStart = offset + 30 + pathLength + extraLength;
    let crc = view.getUint32(offset + 14, true);
    let compressedSize = view.getUint32(offset + 18, true);
    let size = view.getUint32(offset + 22, true);
    let payloadEnd = dataStart + compressedSize;

    if (flags & 0x0008) {
      let cursor = dataStart;
      while (view.getUint32(cursor, true) !== 0x08074b50) {
        cursor += 1;
      }
      crc = view.getUint32(cursor + 4, true);
      compressedSize = view.getUint32(cursor + 8, true);
      size = view.getUint32(cursor + 12, true);
      payloadEnd = cursor;
      expect(payloadEnd - dataStart).toBe(compressedSize);
      offset = cursor + 16;
    } else {
      offset = payloadEnd;
    }

    entries.push({
      path,
      method,
      flags,
      crc32: crc,
      compressedSize,
      size,
      payload: bytes.subarray(dataStart, payloadEnd),
    });
  }

  return entries;
}

function inflateEntry(entry: { method: number; payload: Uint8Array }) {
  return entry.method === METHOD_DEFLATE
    ? new Uint8Array(inflateRawSync(entry.payload))
    : entry.payload;
}

const xml = `<?xml version="1.0"?><rows>${Array.from(
  { length: 2000 },
  (_, index) => `<row r="${index + 1}"><c r="A${index + 1}"><v>${index}</v></c></row>`,
).join("")}</rows>`;

async function* chunked(value: string, chunkSize: number) {
  const bytes = new TextEncoder().encode(value);
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    yield bytes.subarray(offset, offset + chunkSize);
  }
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("crc32", () => {
  it("matches the reference check value and handles empty and binary input", () => {
    expect(crc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926);
    expect(crc32(new Uint8Array())).toBe(0);
    const random = new Uint8Array(70_000);
    for (let index = 0; index < random.length; index += 1) {
      random[index] = (index * 2654435761) >>> 24;
    }
    expect(crc32(random)).toBe(zlibCrc32(random));
  });

  it("gives the same checksum natively and in plain JavaScript, in one piece or in chunks", () => {
    const bytes = new Uint8Array(100_003);
    for (let index = 0; index < bytes.length; index += 1) {
      bytes[index] = (index * 2654435761) >>> 24;
    }
    const expected = zlibCrc32(bytes);
    expect(updateCrc32Portable(0, new TextEncoder().encode("123456789"))).toBe(0xcbf43926);
    expect(updateCrc32Portable(0, new Uint8Array())).toBe(0);
    for (const update of [updateCrc32, updateCrc32Portable]) {
      expect(update(0, bytes)).toBe(expected);
      let checksum = 0;
      for (let start = 0; start < bytes.length; start += 4_096) {
        checksum = update(checksum, bytes.subarray(start, start + 4_096));
      }
      expect(checksum).toBe(expected);
    }
  });

  it("combines two CRC-32 checksums to match the CRC-32 of the concatenated bytes", () => {
    const encoder = new TextEncoder();
    const a = encoder.encode("12345");
    const b = encoder.encode("6789");
    expect(combineCrc32(crc32(a), crc32(b), b.length)).toBe(0xcbf43926);
    expect(combineCrc32(crc32(a), 0, 0)).toBe(crc32(a));
    const big = new Uint8Array(70_000);
    for (let i = 0; i < big.length; i += 1) big[i] = (i * 2654435761) >>> 24;
    const split = 23_456;
    const partA = big.subarray(0, split);
    const partB = big.subarray(split);
    expect(combineCrc32(crc32(partA), crc32(partB), partB.length)).toBe(crc32(big));
  });
});

describe("ZipStreamWriter", () => {
  it("deflates streamed entries and records compressed sizes in descriptors and directory", async () => {
    const sink = new ChunkSink();
    const writer = new ZipStreamWriter(sink);

    await writer.add("xl/worksheets/sheet1.xml", chunked(xml, 4096));
    await writer.add("docProps/app.xml", "<app/>");
    await writer.add("media/blob.bin", Uint8Array.from([1, 2, 3, 4, 5]));
    await writer.finalize();

    const bytes = sink.bytes();
    const entries = readLocalEntries(bytes);
    const source = new TextEncoder().encode(xml);

    expect(entries.map((entry) => entry.path)).toEqual([
      "xl/worksheets/sheet1.xml",
      "docProps/app.xml",
      "media/blob.bin",
    ]);
    expect(entries[0]!.method).toBe(METHOD_DEFLATE);
    expect(entries[0]!.size).toBe(source.length);
    expect(entries[0]!.compressedSize).toBeLessThan(source.length / 4);
    expect(entries[0]!.crc32).toBe(crc32(source));
    expect(Buffer.from(inflateEntry(entries[0]!)).equals(Buffer.from(source))).toBe(true);

    const archive = unzipSync(bytes);
    expect(Buffer.from(archive["xl/worksheets/sheet1.xml"]!).toString()).toBe(xml);
    expect(Buffer.from(archive["docProps/app.xml"]!).toString()).toBe("<app/>");
    expect([...archive["media/blob.bin"]!]).toEqual([1, 2, 3, 4, 5]);
  });

  it("splices pre-deflated entries directly without re-compressing", async () => {
    const encoder = new TextEncoder();
    const head = encoder.encode("<sheetData>");
    const body = encoder.encode(xml);
    const tail = encoder.encode("</sheetData>");
    const cHead = await deflateRawSyncFlush(head)!;
    const cBody = await deflateRawSyncFlush(body)!;
    const { deflateRawSync } = await import("node:zlib");
    const cTail = new Uint8Array(deflateRawSync(tail));

    const sink = new ChunkSink();
    const writer = new ZipStreamWriter(sink);
    await writer.add("xl/worksheets/sheet1.xml", {
      kind: "predeflated",
      chunks: (async function* () {
        yield cHead;
        yield cBody;
        yield cTail;
      })(),
      finish: () => ({
        size: head.length + body.length + tail.length,
        crc32: combineCrc32(
          combineCrc32(crc32(head), crc32(body), body.length),
          crc32(tail),
          tail.length,
        ),
      }),
    });
    await writer.finalize();

    const archive = unzipSync(sink.bytes());
    expect(Buffer.from(archive["xl/worksheets/sheet1.xml"]!).toString()).toBe(
      `<sheetData>${xml}</sheetData>`,
    );
  });

  it("deflates with node:zlib when CompressionStream is unavailable", async () => {
    vi.stubGlobal("CompressionStream", undefined);

    const sink = new ChunkSink();
    const writer = new ZipStreamWriter(sink);
    await writer.add("a.xml", chunked(xml, 4096));
    await writer.finalize();

    const bytes = sink.bytes();
    const [entry] = readLocalEntries(bytes);
    expect(entry!.method).toBe(METHOD_DEFLATE);
    expect(entry!.compressedSize).toBeLessThan(entry!.size / 4);
    expect(Buffer.from(unzipSync(bytes)["a.xml"]!).toString()).toBe(xml);
  });

  it("falls back to stored entries when neither node:zlib nor CompressionStream is available", async () => {
    vi.stubGlobal("process", { ...process, getBuiltinModule: undefined });
    vi.stubGlobal("CompressionStream", undefined);

    const sink = new ChunkSink();
    const writer = new ZipStreamWriter(sink);
    await writer.add("a.xml", xml);
    await writer.finalize();

    const bytes = sink.bytes();
    const [entry] = readLocalEntries(bytes);
    expect(entry!.method).toBe(METHOD_STORED);
    expect(entry!.compressedSize).toBe(entry!.size);
    expect(Buffer.from(unzipSync(bytes)["a.xml"]!).toString()).toBe(xml);
  });

  it("propagates sink failures raised while compressed output is drained", async () => {
    const writer = new ZipStreamWriter({
      async write(chunk: Uint8Array) {
        if (chunk.length > 30) {
          throw new Error("disk full");
        }
      },
    });

    await expect(writer.add("a.xml", chunked(xml, 1024))).rejects.toThrow("disk full");
  });
});

describe("ZipBuilder", () => {
  it("writes parallel blocks as one deflate stream with the original CRC", async () => {
    const zip = new ZipBuilder();
    const source = Buffer.from(xml.repeat(8));
    zip.add("large.xml", source);
    const [entry] = readLocalEntries(await zip.buildAsync());
    expect(entry!.method).toBe(METHOD_DEFLATE);
    expect(entry!.crc32).toBe(zlibCrc32(source));
    expect(inflateRawSync(entry!.payload).equals(source)).toBe(true);
  });

  it("deflates buffered entries when a synchronous deflate is available", () => {
    const zip = new ZipBuilder();
    const source = new TextEncoder().encode(xml);
    zip.add("xl/worksheets/sheet1.xml", source);
    zip.add("tiny.bin", Uint8Array.from([7]));

    const bytes = zip.build();
    const entries = readLocalEntries(bytes);

    expect(entries[0]!.method).toBe(METHOD_DEFLATE);
    expect(entries[0]!.flags).toBe(0);
    expect(entries[0]!.size).toBe(source.length);
    expect(entries[0]!.compressedSize).toBeLessThan(source.length / 4);
    expect(entries[1]!.method).toBe(METHOD_STORED);
    expect(Buffer.from(unzipSync(bytes)["xl/worksheets/sheet1.xml"]!).toString()).toBe(xml);
    expect([...unzipSync(bytes)["tiny.bin"]!]).toEqual([7]);
  });

  it("falls back to stored entries without a synchronous deflate", () => {
    vi.stubGlobal("process", { ...process, getBuiltinModule: undefined });

    const zip = new ZipBuilder();
    zip.add("a.xml", new TextEncoder().encode(xml));
    const bytes = zip.build();
    const [entry] = readLocalEntries(bytes);

    expect(entry!.method).toBe(METHOD_STORED);
    expect(Buffer.from(unzipSync(bytes)["a.xml"]!).toString()).toBe(xml);
  });

  it("deflates with CompressionStream when node:zlib is not available", async () => {
    vi.stubGlobal("process", { ...process, getBuiltinModule: undefined });

    const zip = new ZipBuilder();
    const source = new TextEncoder().encode(xml);
    zip.add("xl/worksheets/sheet1.xml", source);
    zip.add("tiny.bin", Uint8Array.from([7]));

    const stored = zip.build();
    const bytes = await zip.buildAsync();
    const entries = readLocalEntries(bytes);

    expect(entries[0]!.method).toBe(METHOD_DEFLATE);
    expect(entries[0]!.compressedSize).toBeLessThan(source.length / 4);
    expect(entries[1]!.method).toBe(METHOD_STORED);
    expect(bytes.length).toBeLessThan(stored.length / 4);
    expect(Buffer.from(unzipSync(bytes)["xl/worksheets/sheet1.xml"]!).toString()).toBe(xml);
    expect([...unzipSync(bytes)["tiny.bin"]!]).toEqual([7]);
  });

  it("builds the same bytes asynchronously when node:zlib is available", async () => {
    const zip = new ZipBuilder();
    zip.add("a.xml", new TextEncoder().encode(xml));
    zip.add("tiny.bin", Uint8Array.from([7]));

    expect(await zip.buildAsync()).toEqual(zip.build());
  });

  it("stores entries when neither node:zlib nor CompressionStream exists", async () => {
    vi.stubGlobal("process", { ...process, getBuiltinModule: undefined });
    vi.stubGlobal("CompressionStream", undefined);

    const zip = new ZipBuilder();
    zip.add("a.xml", new TextEncoder().encode(xml));
    const bytes = await zip.buildAsync();
    const [entry] = readLocalEntries(bytes);

    expect(entry!.method).toBe(METHOD_STORED);
    expect(Buffer.from(unzipSync(bytes)["a.xml"]!).toString()).toBe(xml);
  });
});

describe("ZipBuilder limits", () => {
  it("names the part-count limit when a workbook has 65,535 parts", () => {
    const zip = new ZipBuilder();
    for (let index = 0; index < 0xffff; index += 1) zip.add(`p${index}.xml`, new Uint8Array(1));
    expect(() => zip.build()).toThrow(
      /65,535 parts, more than the 65,534 createWorkbook\(\) can write\. Use createWorkbookStream\(\)/,
    );
  });
});
