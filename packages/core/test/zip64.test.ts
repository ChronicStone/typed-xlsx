import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { unzipSync } from "fflate";
import { describe, expect, it } from "vite-plus/test";
import { createExcelSchema, createWorkbook } from "../src";
import { crc32, ZipStreamWriter } from "../src/archive/zip";
import { libreOfficeCsvRows, SOFFICE } from "./support/libreoffice";

class ChunkSink {
  readonly chunks: Uint8Array[] = [];

  async write(chunk: Uint8Array) {
    this.chunks.push(chunk);
  }

  bytes() {
    return new Uint8Array(Buffer.concat(this.chunks));
  }
}

const UNZIP = ["/usr/bin/unzip", "/usr/local/bin/unzip", "/opt/homebrew/bin/unzip"].find((path) =>
  existsSync(path),
);
const PYTHON = ["/usr/bin/python3", "/opt/homebrew/bin/python3", "/usr/local/bin/python3"].find(
  (path) => existsSync(path),
);

/**
 * A real ZIP64 archive needs over 4 GiB of data. `zip64Limit` lowers the 32-bit limit so every
 * offset from it on takes the ZIP64 path; readers see the same records as past 4 GiB.
 */
async function zip64Archive(entries: Array<[string, string | Uint8Array]>, zip64Limit: number) {
  const sink = new ChunkSink();
  const writer = new ZipStreamWriter(sink, { zip64Limit });
  for (const [path, data] of entries) await writer.add(path, data);
  await writer.finalize();
  return sink.bytes();
}

function withFile<T>(bytes: Uint8Array, run: (path: string) => T) {
  const dir = mkdtempSync(join(tmpdir(), "typed-xlsx-zip64-"));
  try {
    const path = join(dir, "archive.zip");
    writeFileSync(path, bytes);
    return run(path);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// Entries stay under the lowered limit; the third one starts past it.
const LIMIT = 30_000;
const text = "<row>".repeat(5_000);
/** Bytes deflate can't shrink, so the entries after them start past the limit. */
function noise(length: number, seed: number) {
  const bytes = new Uint8Array(length);
  let state = seed;
  for (let index = 0; index < length; index += 1) {
    state = (Math.imul(state, 1103515245) + 12345) >>> 0;
    bytes[index] = state >>> 24;
  }
  return bytes;
}
const entries: Array<[string, string | Uint8Array]> = [
  ["a.bin", noise(20_000, 1)],
  ["b/c.bin", noise(15_000, 2)],
  ["d.xml", text],
];

describe("ZIP64", () => {
  it("writes ZIP64 offsets and end records past the 32-bit limit", async () => {
    const bytes = await zip64Archive(entries, LIMIT);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

    // Classic end record: an offset past the limit is 0xFFFFFFFF, found through the locator.
    const end = bytes.length - 22;
    expect(view.getUint32(end, true)).toBe(0x06054b50);
    expect(view.getUint32(end + 16, true)).toBe(0xffffffff);
    const locator = end - 20;
    expect(view.getUint32(locator, true)).toBe(0x07064b50);
    const zip64End = Number(view.getBigUint64(locator + 8, true));
    expect(zip64End).toBe(locator - 56);
    expect(view.getUint32(zip64End, true)).toBe(0x06064b50);
    expect(Number(view.getBigUint64(zip64End + 32, true))).toBe(3);
    const centralDirectory = Number(view.getBigUint64(zip64End + 48, true));
    expect(centralDirectory + Number(view.getBigUint64(zip64End + 40, true))).toBe(zip64End);

    // The first entry starts at 0: a plain header. The third starts past the limit: its sizes
    // and offset are in a ZIP64 extra field.
    const headers: number[] = [];
    let header = centralDirectory;
    for (let index = 0; index < 3; index += 1) {
      headers.push(header);
      header +=
        46 +
        view.getUint16(header + 28, true) +
        view.getUint16(header + 30, true) +
        view.getUint16(header + 32, true);
    }
    expect(view.getUint16(headers[0]! + 30, true)).toBe(0);
    expect(view.getUint32(headers[0]! + 42, true)).toBe(0);
    const third = headers[2]!;
    expect(view.getUint32(third, true)).toBe(0x02014b50);
    expect(view.getUint16(third + 6, true)).toBe(45);
    expect(view.getUint32(third + 20, true)).toBe(0xffffffff);
    expect(view.getUint32(third + 24, true)).toBe(0xffffffff);
    expect(view.getUint32(third + 42, true)).toBe(0xffffffff);
    const extra = third + 46 + view.getUint16(third + 28, true);
    expect(view.getUint16(extra, true)).toBe(0x0001);
    expect(view.getUint16(extra + 2, true)).toBe(24);
    expect(Number(view.getBigUint64(extra + 4, true))).toBe(text.length);
    expect(Number(view.getBigUint64(extra + 12, true))).toBeLessThan(text.length);
    const offset = Number(view.getBigUint64(extra + 20, true));
    expect(offset).toBeGreaterThanOrEqual(LIMIT);
    expect(view.getUint32(offset, true)).toBe(0x04034b50);
  });

  it("throws when one entry reaches the limit", async () => {
    const writer = new ZipStreamWriter(new ChunkSink(), { zip64Limit: LIMIT });
    await expect(writer.add("xl/worksheets/sheet1.xml", "x".repeat(LIMIT))).rejects.toThrow(
      "The file part 'xl/worksheets/sheet1.xml' passed 4 GiB, more than typed-xlsx can write for one part.",
    );
  });

  it("is read back by fflate", async () => {
    const archive = unzipSync(await zip64Archive(entries, LIMIT));
    expect(Object.keys(archive)).toEqual(["a.bin", "b/c.bin", "d.xml"]);
    expect(Buffer.from(archive["d.xml"]!).toString()).toBe(text);
    expect(Buffer.from(archive["b/c.bin"]!).equals(Buffer.from(noise(15_000, 2)))).toBe(true);
  });

  it.skipIf(!UNZIP)("passes Info-ZIP's integrity test", async () => {
    const bytes = await zip64Archive(entries, LIMIT);
    const output = withFile(bytes, (path) => execFileSync(UNZIP!, ["-t", path]).toString());
    expect(output).toContain("No errors detected");
  });

  it.skipIf(!PYTHON)("is read back by Python's zipfile", async () => {
    const bytes = await zip64Archive(entries, LIMIT);
    const script = [
      "import sys, zipfile, zlib",
      "z = zipfile.ZipFile(sys.argv[1])",
      "assert z.testzip() is None",
      "print(','.join(f'{i.filename}:{i.file_size}:{i.CRC}' for i in z.infolist()))",
    ].join("\n");
    const output = withFile(bytes, (path) =>
      execFileSync(PYTHON!, ["-I", "-c", script, path]).toString().trim(),
    );
    const encode = (data: string | Uint8Array) =>
      typeof data === "string" ? new TextEncoder().encode(data) : data;
    expect(output).toBe(
      entries.map(([path, data]) => `${path}:${data.length}:${crc32(encode(data))}`).join(","),
    );
  });

  it.skipIf(!SOFFICE)("opens as a workbook in LibreOffice", { timeout: 180_000 }, async () => {
    const schema = createExcelSchema<{ name: string; amount: number }>()
      .column("name", { header: "Name", accessor: "name" })
      .column("amount", { header: "Amount", accessor: "amount" })
      .build();
    const workbook = createWorkbook()
      .sheet("S")
      .table("t", { schema, rows: [{ name: "Ada", amount: 7 }] })
      .toUint8ArraySync();
    // Image-like noise first, so the workbook's own parts start past the lowered limit.
    const parts = [["xl/media/noise.bin", noise(20_000, 3)] as [string, Uint8Array]].concat(
      Object.entries(unzipSync(workbook)),
    );
    const bytes = await zip64Archive(parts, 20_100);
    expect(Buffer.from(bytes).includes(Buffer.from([0x50, 0x4b, 0x06, 0x07]))).toBe(true);
    expect(libreOfficeCsvRows(bytes)).toEqual([
      ["Name", "Amount"],
      ["Ada", "7"],
    ]);
  });

  it("writes plain ZIP records below the limit", async () => {
    const bytes = await zip64Archive(entries, 0xffffffff);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    expect(view.getUint32(bytes.length - 22, true)).toBe(0x06054b50);
    expect(view.getUint32(bytes.length - 42, true)).not.toBe(0x07064b50);
    expect(Buffer.from(bytes).includes(Buffer.from([0x50, 0x4b, 0x06, 0x06]))).toBe(false);
  });
});
