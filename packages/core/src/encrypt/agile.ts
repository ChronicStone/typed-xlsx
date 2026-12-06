// ECMA-376 Agile Encryption (MS-OFFCRYPTO 2.3.4.10 to 2.3.4.15) with AES-256-CBC and SHA-512, the
// parameters Excel itself writes. Only Web Crypto is used, so this runs in Node, Bun, Deno,
// browsers and Workers.
import { createCompoundFile, MAX_COMPOUND_STREAM_SIZE, type CompoundStream } from "./cfb";

const SALT_SIZE = 16;
const BLOCK_SIZE = 16;
const KEY_BYTES = 32;
const HASH_SIZE = 64;
const SEGMENT_SIZE = 4096;
export const SPIN_COUNT = 100_000;
/** Excel refuses longer passwords when opening a file. */
export const MAX_PASSWORD_LENGTH = 255;
/** Packages this large or larger do not fit in a version 3 compound file stream. */
export const MAX_PACKAGE_SIZE = MAX_COMPOUND_STREAM_SIZE - 8 - BLOCK_SIZE;

// Block keys of MS-OFFCRYPTO 2.3.4.11 and 2.3.4.14.
const BLOCK_KEY_VERIFIER_INPUT = [0xfe, 0xa7, 0xd2, 0x76, 0x3b, 0x4b, 0x9e, 0x79];
const BLOCK_KEY_VERIFIER_VALUE = [0xd7, 0xaa, 0x0f, 0x6d, 0x30, 0x61, 0x34, 0x4e];
const BLOCK_KEY_KEY_VALUE = [0x14, 0x6e, 0x0b, 0xe7, 0xab, 0xac, 0xd0, 0xd6];
const BLOCK_KEY_HMAC_KEY = [0x5f, 0xb2, 0xad, 0x01, 0x0c, 0xb9, 0xe1, 0xf6];
const BLOCK_KEY_HMAC_VALUE = [0xa0, 0x67, 0x7f, 0x02, 0xb2, 0x2c, 0x84, 0x33];

function subtle(): SubtleCrypto {
  const crypto = globalThis.crypto;
  if (!crypto?.subtle) {
    throw new Error(
      "encryptWorkbook() needs Web Crypto (globalThis.crypto.subtle). In browsers it is only available on secure (https) pages.",
    );
  }
  return crypto.subtle;
}

function concat(...parts: ArrayLike<number>[]) {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function uint32(value: number) {
  const out = new Uint8Array(4);
  new DataView(out.buffer).setUint32(0, value, true);
  return out;
}

async function sha512(data: Uint8Array<ArrayBuffer>) {
  return new Uint8Array(await subtle().digest("SHA-512", data));
}

function utf16le(text: string) {
  const out = new Uint8Array(text.length * 2);
  const view = new DataView(out.buffer);
  for (let index = 0; index < text.length; index++) {
    view.setUint16(index * 2, text.charCodeAt(index), true);
  }
  return out;
}

/** H_n of MS-OFFCRYPTO 2.3.4.11: SHA-512(salt + password), then `spinCount` rounds of SHA-512(i + H). */
export async function hashPassword(password: string, salt: Uint8Array, spinCount: number) {
  let hash = await sha512(concat(salt, utf16le(password)));
  const round = new Uint8Array(4 + HASH_SIZE);
  const roundView = new DataView(round.buffer);
  for (let iterator = 0; iterator < spinCount; iterator++) {
    roundView.setUint32(0, iterator, true);
    round.set(hash, 4);
    hash = await sha512(round);
  }
  return hash;
}

/** The key for one block key: SHA-512(H_n + blockKey), cut to 256 bits. */
export async function deriveKey(passwordHash: Uint8Array, blockKey: ArrayLike<number>) {
  return (await sha512(concat(passwordHash, blockKey))).slice(0, KEY_BYTES);
}

async function importAesKey(key: Uint8Array<ArrayBuffer>) {
  return subtle().importKey("raw", key, "AES-CBC", false, ["encrypt"]);
}

// Web Crypto always adds PKCS#7 padding. Office data is already a whole number of blocks and has no
// padding, and in CBC the padding block only changes what follows the data, so cutting it off gives
// the unpadded ciphertext.
async function aesCbc(key: CryptoKey, iv: Uint8Array<ArrayBuffer>, data: Uint8Array<ArrayBuffer>) {
  const encrypted = await subtle().encrypt({ name: "AES-CBC", iv }, key, data);
  return new Uint8Array(encrypted, 0, data.length);
}

async function blockIv(salt: Uint8Array, blockKey: ArrayLike<number>) {
  return (await sha512(concat(salt, blockKey))).slice(0, BLOCK_SIZE);
}

function base64(bytes: Uint8Array) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

export interface AgileEncryptionOverrides {
  /** Spin count of the password hash. Office uses 100000; tests lower it to run faster. */
  spinCount?: number;
  /** Source of random bytes. Tests pass a fixed one to get known answers. */
  randomBytes?: (size: number) => Uint8Array<ArrayBuffer>;
}

function defaultRandomBytes(size: number) {
  return globalThis.crypto.getRandomValues(new Uint8Array(size));
}

function encryptionInfoXml(fields: {
  keyDataSalt: Uint8Array;
  encryptedHmacKey: Uint8Array;
  encryptedHmacValue: Uint8Array;
  spinCount: number;
  passwordSalt: Uint8Array;
  encryptedVerifierHashInput: Uint8Array;
  encryptedVerifierHashValue: Uint8Array;
  encryptedKeyValue: Uint8Array;
}) {
  const cipher = `saltSize="${SALT_SIZE}" blockSize="${BLOCK_SIZE}" keyBits="${KEY_BYTES * 8}" hashSize="${HASH_SIZE}" cipherAlgorithm="AES" cipherChaining="ChainingModeCBC" hashAlgorithm="SHA512"`;
  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\r\n` +
    `<encryption xmlns="http://schemas.microsoft.com/office/2006/encryption" xmlns:p="http://schemas.microsoft.com/office/2006/keyEncryptor/password" xmlns:c="http://schemas.microsoft.com/office/2006/keyEncryptor/certificate">` +
    `<keyData ${cipher} saltValue="${base64(fields.keyDataSalt)}"/>` +
    `<dataIntegrity encryptedHmacKey="${base64(fields.encryptedHmacKey)}" encryptedHmacValue="${base64(fields.encryptedHmacValue)}"/>` +
    `<keyEncryptors><keyEncryptor uri="http://schemas.microsoft.com/office/2006/keyEncryptor/password">` +
    `<p:encryptedKey spinCount="${fields.spinCount}" ${cipher} saltValue="${base64(fields.passwordSalt)}" encryptedVerifierHashInput="${base64(fields.encryptedVerifierHashInput)}" encryptedVerifierHashValue="${base64(fields.encryptedVerifierHashValue)}" encryptedKeyValue="${base64(fields.encryptedKeyValue)}"/>` +
    `</keyEncryptor></keyEncryptors></encryption>`
  );
}

/** EncryptionInfo stream (MS-OFFCRYPTO 2.3.4.10): version 4.4, reserved 0x40, then the XML. */
function encryptionInfoStream(xml: string) {
  return concat([4, 0, 4, 0, 0x40, 0, 0, 0], new TextEncoder().encode(xml));
}

// The \x06DataSpaces storage of MS-OFFCRYPTO 2.1 that marks the EncryptedPackage stream as
// transformed by "StrongEncryptionTransform". Excel writes it next to every encrypted package.

/** UNICODE-LP-P4: byte length, UTF-16LE text, zero padding to a multiple of 4 bytes. */
function lengthPrefixedUtf16(text: string) {
  const encoded = utf16le(text);
  return concat(uint32(encoded.length), encoded, new Uint8Array((4 - (encoded.length % 4)) % 4));
}

const VERSION_1_0 = [1, 0, 0, 0];

function dataSpaceVersion() {
  // FeatureIdentifier, then reader, updater and writer versions 1.0.
  return concat(
    lengthPrefixedUtf16("Microsoft.Container.DataSpaces"),
    VERSION_1_0,
    VERSION_1_0,
    VERSION_1_0,
  );
}

function dataSpaceMap() {
  const entry = concat(
    uint32(1), // one reference component
    uint32(0), // of type stream
    lengthPrefixedUtf16("EncryptedPackage"),
    lengthPrefixedUtf16("StrongEncryptionDataSpace"),
  );
  return concat(uint32(8), uint32(1), uint32(4 + entry.length), entry);
}

function dataSpaceDefinition() {
  return concat(uint32(8), uint32(1), lengthPrefixedUtf16("StrongEncryptionTransform"));
}

function transformInfoPrimary() {
  const id = lengthPrefixedUtf16("{FF9A3F03-56EF-4613-BDD5-5A41C1D07246}");
  return concat(
    uint32(8 + id.length), // bytes before TransformName
    uint32(1), // transform type
    id,
    lengthPrefixedUtf16("Microsoft.Container.EncryptionTransform"),
    VERSION_1_0,
    VERSION_1_0,
    VERSION_1_0,
    uint32(0), // EncryptionName: empty
    uint32(0), // EncryptionBlockSize
    uint32(0), // CipherMode
    uint32(4), // Reserved
  );
}

/** Segments encrypted at once; each needs two Web Crypto calls, which run in parallel. */
const SEGMENT_BATCH = 64;

/**
 * Encrypts an OOXML package with a password and returns the compound file Excel opens.
 * The caller checks the password and the package; see `encryptWorkbook`.
 */
export async function encryptPackage(
  pkg: Uint8Array,
  password: string,
  overrides: AgileEncryptionOverrides = {},
): Promise<Uint8Array> {
  const spinCount = overrides.spinCount ?? SPIN_COUNT;
  const random = overrides.randomBytes ?? defaultRandomBytes;
  const webCrypto = subtle();

  // Password key encryptor: three keys from the password, each wrapping one secret.
  const passwordSalt = random(SALT_SIZE);
  const passwordHash = await hashPassword(password, passwordSalt, spinCount);
  const [verifierInputKey, verifierValueKey, keyValueKey] = await Promise.all(
    [BLOCK_KEY_VERIFIER_INPUT, BLOCK_KEY_VERIFIER_VALUE, BLOCK_KEY_KEY_VALUE].map(
      async (blockKey) => importAesKey(await deriveKey(passwordHash, blockKey)),
    ),
  );
  const verifierHashInput = random(SALT_SIZE);
  const intermediateKey = random(KEY_BYTES);
  const [encryptedVerifierHashInput, encryptedVerifierHashValue, encryptedKeyValue] =
    await Promise.all([
      aesCbc(verifierInputKey!, passwordSalt, verifierHashInput),
      aesCbc(verifierValueKey!, passwordSalt, await sha512(verifierHashInput)),
      aesCbc(keyValueKey!, passwordSalt, intermediateKey),
    ]);

  // Package: 8-byte size, then 4096-byte segments, each with IV SHA-512(keyDataSalt + index).
  const keyDataSalt = random(SALT_SIZE);
  const dataKey = await importAesKey(intermediateKey);
  const segmentCount = Math.ceil(pkg.length / SEGMENT_SIZE);
  const encryptedSize = 8 + Math.ceil(pkg.length / BLOCK_SIZE) * BLOCK_SIZE;

  const placeholderXml = encryptionInfoXml({
    keyDataSalt,
    encryptedHmacKey: new Uint8Array(HASH_SIZE),
    encryptedHmacValue: new Uint8Array(HASH_SIZE),
    spinCount,
    passwordSalt,
    encryptedVerifierHashInput,
    encryptedVerifierHashValue,
    encryptedKeyValue,
  });
  const encryptionInfo: CompoundStream = {
    name: "EncryptionInfo",
    size: encryptionInfoStream(placeholderXml).length,
  };
  const encryptedPackage: CompoundStream = { name: "EncryptedPackage", size: encryptedSize };
  const fixedStreams = {
    version: dataSpaceVersion(),
    map: dataSpaceMap(),
    definition: dataSpaceDefinition(),
    primary: transformInfoPrimary(),
  };
  const version: CompoundStream = { name: "Version", size: fixedStreams.version.length };
  const map: CompoundStream = { name: "DataSpaceMap", size: fixedStreams.map.length };
  const definition: CompoundStream = {
    name: "StrongEncryptionDataSpace",
    size: fixedStreams.definition.length,
  };
  const primary: CompoundStream = { name: "\u0006Primary", size: fixedStreams.primary.length };
  const file = createCompoundFile([
    encryptionInfo,
    encryptedPackage,
    {
      name: "\u0006DataSpaces",
      children: [
        version,
        map,
        { name: "DataSpaceInfo", children: [definition] },
        {
          name: "TransformInfo",
          children: [{ name: "StrongEncryptionTransform", children: [primary] }],
        },
      ],
    },
  ]);
  file.streams.get(version)!.set(fixedStreams.version);
  file.streams.get(map)!.set(fixedStreams.map);
  file.streams.get(definition)!.set(fixedStreams.definition);
  file.streams.get(primary)!.set(fixedStreams.primary);

  const packageStream = file.streams.get(encryptedPackage)!;
  new DataView(packageStream.buffer, packageStream.byteOffset).setBigUint64(
    0,
    BigInt(pkg.length),
    true,
  );
  const encryptSegment = async (index: number) => {
    const start = index * SEGMENT_SIZE;
    const plain = pkg.subarray(start, Math.min(start + SEGMENT_SIZE, pkg.length));
    const paddedLength = Math.ceil(plain.length / BLOCK_SIZE) * BLOCK_SIZE;
    const input = new Uint8Array(paddedLength);
    input.set(plain);
    const iv = await blockIv(keyDataSalt, uint32(index));
    packageStream.set(await aesCbc(dataKey, iv, input), 8 + start);
  };
  for (let batch = 0; batch < segmentCount; batch += SEGMENT_BATCH) {
    const pending: Promise<void>[] = [];
    for (let index = batch; index < Math.min(batch + SEGMENT_BATCH, segmentCount); index++) {
      pending.push(encryptSegment(index));
    }
    await Promise.all(pending);
  }

  // Data integrity (2.3.4.14): HMAC-SHA512 of the whole EncryptedPackage stream with a random key,
  // both encrypted with the intermediate key.
  const hmacKey = random(HASH_SIZE);
  const signingKey = await webCrypto.importKey(
    "raw",
    hmacKey,
    { name: "HMAC", hash: "SHA-512" },
    false,
    ["sign"],
  );
  const hmacValue = new Uint8Array(
    await webCrypto.sign("HMAC", signingKey, packageStream as Uint8Array<ArrayBuffer>),
  );
  const [encryptedHmacKey, encryptedHmacValue] = await Promise.all([
    blockIv(keyDataSalt, BLOCK_KEY_HMAC_KEY).then((iv) => aesCbc(dataKey, iv, hmacKey)),
    blockIv(keyDataSalt, BLOCK_KEY_HMAC_VALUE).then((iv) => aesCbc(dataKey, iv, hmacValue)),
  ]);

  const info = encryptionInfoStream(
    encryptionInfoXml({
      keyDataSalt,
      encryptedHmacKey,
      encryptedHmacValue,
      spinCount,
      passwordSalt,
      encryptedVerifierHashInput,
      encryptedVerifierHashValue,
      encryptedKeyValue,
    }),
  );
  file.streams.get(encryptionInfo)!.set(info);
  return file.bytes;
}
