import { createDecipheriv, createHash, createHmac } from "node:crypto";
import { describe, expect, it } from "vite-plus/test";
import { createExcelSchema, createWorkbook, createWorkbookStream } from "../src";
import { encryptWorkbook } from "../src/encrypt";
import { deriveKey, encryptPackage, hashPassword } from "../src/encrypt/agile";
import { createCompoundFile } from "../src/encrypt/cfb";
import { readCompoundFile } from "./support/cfb-reader";
import { unzipWorkbookEntries } from "./support/xlsx";

const hex = (bytes: Uint8Array) => Buffer.from(bytes).toString("hex");
const fromHex = (text: string) => new Uint8Array(Buffer.from(text, "hex"));
const BLOCK_KEY_KEY_VALUE = [0x14, 0x6e, 0x0b, 0xe7, 0xab, 0xac, 0xd0, 0xd6];
const BLOCK_KEY_VERIFIER_INPUT = [0xfe, 0xa7, 0xd2, 0x76, 0x3b, 0x4b, 0x9e, 0x79];
const BLOCK_KEY_VERIFIER_VALUE = [0xd7, 0xaa, 0x0f, 0x6d, 0x30, 0x61, 0x34, 0x4e];
const SPIN_SLOW = { timeout: 60_000 };

function aesDecrypt(key: Uint8Array, iv: Uint8Array, data: Uint8Array) {
  const decipher = createDecipheriv("aes-256-cbc", key, iv).setAutoPadding(false);
  return new Uint8Array(Buffer.concat([decipher.update(data), decipher.final()]));
}

function attribute(xml: string, name: string) {
  const match = new RegExp(`\\b${name}="([^"]*)"`).exec(xml);
  if (!match) throw new Error(`missing ${name}`);
  return match[1]!;
}

/**
 * Decrypts an encrypted package the way a reader does (MS-OFFCRYPTO 2.3.4.15), with Node's own
 * AES and SHA-512, and returns the package, or throws when the password or the HMAC is wrong.
 */
async function decrypt(file: Uint8Array, password: string) {
  const { streams } = readCompoundFile(file);
  const info = streams.get("EncryptionInfo")!;
  expect(Array.from(info.subarray(0, 8))).toEqual([4, 0, 4, 0, 0x40, 0, 0, 0]);
  const xml = Buffer.from(info.subarray(8)).toString("utf8");
  const encryptedKey = /<p:encryptedKey [^>]*>/.exec(xml)![0];
  const keyData = /<keyData [^>]*>/.exec(xml)![0];
  const b64 = (source: string, name: string) =>
    new Uint8Array(Buffer.from(attribute(source, name), "base64"));
  const salt = b64(encryptedKey, "saltValue");
  const spinCount = Number(attribute(encryptedKey, "spinCount"));
  const hash = await hashPassword(password, salt, spinCount);

  const verifierInput = aesDecrypt(
    await deriveKey(hash, BLOCK_KEY_VERIFIER_INPUT),
    salt,
    b64(encryptedKey, "encryptedVerifierHashInput"),
  );
  const verifierHash = aesDecrypt(
    await deriveKey(hash, BLOCK_KEY_VERIFIER_VALUE),
    salt,
    b64(encryptedKey, "encryptedVerifierHashValue"),
  );
  if (hex(createHash("sha512").update(verifierInput).digest()) !== hex(verifierHash)) {
    throw new Error("wrong password");
  }
  const key = aesDecrypt(
    await deriveKey(hash, BLOCK_KEY_KEY_VALUE),
    salt,
    b64(encryptedKey, "encryptedKeyValue"),
  );

  const keyDataSalt = b64(keyData, "saltValue");
  const iv = (blockKey: Uint8Array) =>
    createHash("sha512").update(keyDataSalt).update(blockKey).digest().subarray(0, 16);
  const integrity = /<dataIntegrity [^>]*>/.exec(xml)![0];
  const hmacKey = aesDecrypt(
    key,
    iv(fromHex("5fb2ad010cb9e1f6")),
    b64(integrity, "encryptedHmacKey"),
  );
  const hmacValue = aesDecrypt(
    key,
    iv(fromHex("a0677f02b22c8433")),
    b64(integrity, "encryptedHmacValue"),
  );
  const pkg = streams.get("EncryptedPackage")!;
  if (hex(createHmac("sha512", hmacKey).update(pkg).digest()) !== hex(hmacValue)) {
    throw new Error("HMAC mismatch");
  }

  const size = Number(new DataView(pkg.buffer, pkg.byteOffset).getBigUint64(0, true));
  const out = new Uint8Array(Math.ceil(size / 16) * 16);
  for (let segment = 0; segment * 4096 < size; segment++) {
    const counter = new Uint8Array(4);
    new DataView(counter.buffer).setUint32(0, segment, true);
    const start = segment * 4096;
    const end = Math.min(start + 4096, out.length);
    out.set(aesDecrypt(key, iv(counter), pkg.subarray(8 + start, 8 + end)), start);
  }
  return out.subarray(0, size);
}

function payload(size: number) {
  const bytes = new Uint8Array(size);
  for (let index = 0; index < size; index++) bytes[index] = (index * 31 + 7) & 0xff;
  return bytes;
}

const fast = { spinCount: 1 };

describe("key derivation", () => {
  // Values computed with msoffcrypto-tool 5.4.2 (ECMA376Agile._derive_iterated_hash_from_password
  // and _derive_encryption_key), salt 00 01 .. 0f, spin count 100000.
  it("matches msoffcrypto-tool for an ASCII password", SPIN_SLOW, async () => {
    const hash = await hashPassword("s3cret", fromHex("000102030405060708090a0b0c0d0e0f"), 100_000);
    expect(hex(hash)).toBe(
      "1623e0bb55a0ad6cd6efa18e90b1398f3f6402a124f76dbb12e2dcc78e6ce27b9f5f82588d14b7bf24f52b2a4639c1315fa9e9404e6d2fbaee0281ed8c9d3a2d",
    );
    expect(hex(await deriveKey(hash, BLOCK_KEY_VERIFIER_INPUT))).toBe(
      "6c5111f36856372098c8869c0eb33e14fd2395661376f3df3ea5e056778959f0",
    );
    expect(hex(await deriveKey(hash, BLOCK_KEY_VERIFIER_VALUE))).toBe(
      "23dbc5faba01907cb8d789cf87fb86c394ce0bf303074841624f75390ad42c73",
    );
    expect(hex(await deriveKey(hash, BLOCK_KEY_KEY_VALUE))).toBe(
      "04b89544d056a86e12afe44cf3585f53fdce03fc6c679a704cef50d5385ff6ac",
    );
  });

  it("matches msoffcrypto-tool for a non-ASCII password (UTF-16LE)", SPIN_SLOW, async () => {
    const hash = await hashPassword(
      "pässwörd-日本",
      fromHex("000102030405060708090a0b0c0d0e0f"),
      100_000,
    );
    expect(hex(await deriveKey(hash, BLOCK_KEY_KEY_VALUE))).toBe(
      "7af44c5c6c54afb9fb676e9524405ec78e803eac60e80616f18cedca45280f01",
    );
  });

  // A file encrypted by Microsoft Office, from msoffcrypto-tool's test suite
  // (ECMA376Agile.makekey_from_password): password "Password1234_" unwraps this key.
  it("unwraps the key of a file Office encrypted", SPIN_SLOW, async () => {
    const salt = fromHex("4c725d45dc610f939412a04da7910466");
    const hash = await hashPassword("Password1234_", salt, 100_000);
    const key = aesDecrypt(
      await deriveKey(hash, BLOCK_KEY_KEY_VALUE),
      salt,
      fromHex("a16cd5165a7ab9d271113ed386a78cf49692e8e527b0c5fc0055ed080b7cb94b"),
    );
    expect(hex(key)).toBe("40206609d9faadf24b076aebf2c435b74292c8b8a7aa81bc679be89711b02ac2");
  });
});

describe("encryptWorkbook", () => {
  const schema = createExcelSchema<{ name: string; amount: number }>()
    .column("name", { header: "Name", accessor: "name" })
    .column("amount", { header: "Amount", accessor: "amount" })
    .build();
  const workbook = () =>
    createWorkbook()
      .sheet("Secret")
      .table("t", { schema, rows: [{ name: "Alice", amount: 42 }] });

  it("round-trips a workbook with the default parameters", SPIN_SLOW, async () => {
    const plain = await workbook().toUint8Array();
    const encrypted = await encryptWorkbook(plain, { password: "s3cret" });
    const { streams } = readCompoundFile(encrypted);
    const xml = Buffer.from(streams.get("EncryptionInfo")!.subarray(8)).toString("utf8");
    expect(xml).toContain('spinCount="100000"');
    expect(xml).toContain('keyBits="256"');
    expect(xml).toContain('hashAlgorithm="SHA512"');
    const decrypted = await decrypt(encrypted, "s3cret");
    expect(decrypted).toEqual(plain);
    expect(unzipWorkbookEntries(decrypted).get("xl/sharedStrings.xml")).toContain("Alice");
    await expect(decrypt(encrypted, "s3cret ")).rejects.toThrow("wrong password");
  });

  it("uses fresh salts and keys for every file", async () => {
    const plain = await workbook().toUint8Array();
    const [a, b] = await Promise.all([
      encryptPackage(plain, "pw", fast),
      encryptPackage(plain, "pw", fast),
    ]);
    expect(hex(a)).not.toBe(hex(b));
  });

  it("detects a tampered package through the HMAC", async () => {
    const encrypted = await encryptPackage(payload(10_000), "pw", fast);
    const pkg = readCompoundFile(encrypted).entries.find(
      (entry) => entry.name === "EncryptedPackage",
    )!;
    encrypted[512 + pkg.start * 512 + 100]! ^= 1;
    await expect(decrypt(encrypted, "pw")).rejects.toThrow("HMAC mismatch");
  });

  it("writes the \\x06DataSpaces streams Office writes", async () => {
    const { streams } = readCompoundFile(await encryptPackage(payload(10), "pw", fast));
    // Bytes from msoffcrypto-tool's DefaultContent (taken from herumi/msoffice).
    const expected: Record<string, string> = {
      "\u0006DataSpaces/Version":
        "3c0000004d006900630072006f0073006f00660074002e0043006f006e007400610069006e00650072002e004400610074006100530070006100630065007300010000000100000001000000",
      "\u0006DataSpaces/DataSpaceMap":
        "08000000010000006800000001000000000000002000000045006e0063007200790070007400650064005000610063006b00610067006500320000005300740072006f006e00670045006e006300720079007000740069006f006e004400610074006100530070006100630065000000",
      "\u0006DataSpaces/DataSpaceInfo/StrongEncryptionDataSpace":
        "0800000001000000320000005300740072006f006e00670045006e006300720079007000740069006f006e005400720061006e00730066006f0072006d000000",
      "\u0006DataSpaces/TransformInfo/StrongEncryptionTransform/\u0006Primary":
        "58000000010000004c0000007b00460046003900410033004600300033002d0035003600450046002d0034003600310033002d0042004400440035002d003500410034003100430031004400300037003200340036007d004e0000004d006900630072006f0073006f00660074002e0043006f006e007400610069006e00650072002e0045006e006300720079007000740069006f006e005400720061006e00730066006f0072006d00000001000000010000000100000000000000000000000000000004000000",
    };
    for (const [path, bytes] of Object.entries(expected)) {
      expect(hex(streams.get(path)!), path).toBe(bytes);
    }
  });

  // Sizes around the 16-byte block, the 4096-byte segment and the 4096-byte mini stream cutoff
  // (the stream is the package rounded up to 16 bytes, plus 8).
  for (const size of [1, 15, 16, 17, 4079, 4080, 4095, 4096, 4097, 8192, 70_000]) {
    it(`round-trips a ${size}-byte package`, async () => {
      const plain = payload(size);
      const encrypted = await encryptPackage(plain, "pw", fast);
      const file = readCompoundFile(encrypted);
      const streamSize = file.entries.find((entry) => entry.name === "EncryptedPackage")!.size;
      expect(streamSize).toBe(8 + Math.ceil(size / 16) * 16);
      expect(await decrypt(encrypted, "pw")).toEqual(plain);
    });
  }

  it("keeps a package under 4088 bytes in the mini stream and a larger one in sectors", async () => {
    const small = readCompoundFile(await encryptPackage(payload(4080), "pw", fast));
    const large = readCompoundFile(await encryptPackage(payload(4081), "pw", fast));
    const size = (file: typeof small) =>
      file.entries.find((entry) => entry.name === "EncryptedPackage")!.size;
    expect(size(small)).toBe(4088);
    expect(size(large)).toBe(4104);
    expect(small.miniStreams.has("EncryptedPackage")).toBe(true);
    expect(large.miniStreams.has("EncryptedPackage")).toBe(false);
    expect(large.miniStreams.has("EncryptionInfo")).toBe(true);
  });

  it(
    "round-trips a 50 MB package, whose FAT needs DIFAT sectors",
    { timeout: 120_000 },
    async () => {
      const plain = payload(50 * 1024 * 1024);
      const encrypted = await encryptPackage(plain, "pw", fast);
      const file = readCompoundFile(encrypted);
      // 50 MB is 102,400 data sectors; with the FAT and DIFAT that takes 807 FAT sectors: 109 listed
      // in the header and 698 in 6 DIFAT sectors of 127 entries.
      expect(file.header.fatSectors).toBe(807);
      expect(file.header.difatSectors).toBe(6);
      expect(await decrypt(encrypted, "pw")).toEqual(plain);
    },
  );

  it("reads Blob, ArrayBuffer and ReadableStream sources", SPIN_SLOW, async () => {
    const plain = await workbook().toUint8Array();
    const stream = createWorkbookStream();
    const table = await stream.sheet("Secret").table("t", { schema });
    await table.commit({ rows: [{ name: "Alice", amount: 42 }] });
    const [fromBlob, fromBuffer, fromStream] = await Promise.all([
      encryptWorkbook(new Blob([plain as Uint8Array<ArrayBuffer>]), { password: "a" }),
      encryptWorkbook(plain.slice().buffer, { password: "b" }),
      encryptWorkbook(stream.toReadableStream(), { password: "c" }),
    ]);
    expect(await decrypt(fromBlob, "a")).toEqual(plain);
    expect(await decrypt(fromBuffer, "b")).toEqual(plain);
    expect(
      unzipWorkbookEntries(await decrypt(fromStream, "c")).get("xl/sharedStrings.xml"),
    ).toContain("Alice");
  });

  it("refuses passwords Excel would not take and input that is not an .xlsx", async () => {
    const plain = await workbook().toUint8Array();
    await expect(encryptWorkbook(plain, { password: "" })).rejects.toThrow("non-empty password");
    await expect(encryptWorkbook(plain, { password: "x".repeat(256) })).rejects.toThrow(
      "at most 255",
    );
    await expect(encryptWorkbook(new Uint8Array([1, 2, 3, 4]), { password: "pw" })).rejects.toThrow(
      ".xlsx file",
    );
    const encrypted = await encryptPackage(plain, "pw", fast);
    await expect(encryptWorkbook(encrypted, { password: "pw" })).rejects.toThrow(
      "already encrypted",
    );
    await expect(encryptWorkbook("nope" as never, { password: "pw" })).rejects.toThrow(
      "Uint8Array",
    );
  });

  it("explains a Promise source and counts an emoji password in UTF-16 code units", async () => {
    // toUint8Array() is async in 6.0: passing it without await is the likely mistake.
    await expect(
      encryptWorkbook(workbook().toUint8Array() as never, { password: "pw" }),
    ).rejects.toThrow("encryptWorkbook(await workbook.toUint8Array(), { password })");
    await expect(
      encryptWorkbook(new Uint8Array(4), { password: "🔒".repeat(128) }),
    ).rejects.toThrow(
      "the password has 256 UTF-16 code units (an emoji counts as 2); Excel accepts at most 255.",
    );
  });
});

describe("compound file writer", () => {
  it("writes a tree whose siblings form a valid red-black tree", () => {
    const children = Array.from({ length: 13 }, (_, index) => ({
      name: `Stream${index}`,
      size: index * 700,
    }));
    const file = createCompoundFile([
      ...children,
      { name: "Storage", children: children.slice(0, 5).map((c) => ({ ...c })) },
    ]);
    for (const [stream, view] of file.streams) view.fill(stream.size & 0xff);
    const read = readCompoundFile(file.bytes);
    expect(read.streams.size).toBe(18);
    expect(read.streams.get("Stream12")).toEqual(new Uint8Array(8400).fill(8400 & 0xff));
    expect(read.streams.get("Storage/Stream3")).toEqual(new Uint8Array(2100).fill(2100 & 0xff));
    expect(read.streams.get("Stream0")).toEqual(new Uint8Array());
  });

  it("rejects duplicate names, bad names and streams over 4 GiB", () => {
    expect(() =>
      createCompoundFile([
        { name: "A", size: 1 },
        { name: "a", size: 1 },
      ]),
    ).toThrow("Duplicate");
    expect(() => createCompoundFile([{ name: "a/b", size: 1 }])).toThrow("Invalid");
    expect(() => createCompoundFile([{ name: "big", size: 2 ** 32 }])).toThrow("at most");
  });
});
