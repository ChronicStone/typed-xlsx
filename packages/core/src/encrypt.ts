// `typed-xlsx/encrypt`: password-to-open encryption for a finished .xlsx file. It lives in its own
// entry so the main and `typed-xlsx/core` bundles carry none of this code.
import { encryptPackage, MAX_PACKAGE_SIZE, MAX_PASSWORD_LENGTH } from "./encrypt/agile";

/** The bytes of an .xlsx file, in any of the forms the builders return them. */
export type EncryptWorkbookSource = Uint8Array | ArrayBuffer | Blob | ReadableStream<Uint8Array>;

export interface EncryptWorkbookOptions {
  /**
   * The password Excel asks for when the file is opened: 1 to 255 characters, as Excel allows,
   * counted in UTF-16 code units (an emoji counts as 2). It is used as given, without Unicode
   * normalization: "é" typed as one character or as "e" and an accent are different passwords.
   * There is no way to recover a file whose password is lost.
   */
  password: string;
}

async function readSource(source: EncryptWorkbookSource): Promise<Uint8Array> {
  if (source instanceof Uint8Array) return source;
  if (source instanceof ArrayBuffer) return new Uint8Array(source);
  if (typeof Blob !== "undefined" && source instanceof Blob) {
    return new Uint8Array(await source.arrayBuffer());
  }
  if (typeof (source as ReadableStream<Uint8Array>)?.getReader === "function") {
    const reader = (source as ReadableStream<Uint8Array>).getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      size += value.length;
      if (size > MAX_PACKAGE_SIZE) {
        await reader.cancel();
        throw tooLarge(size);
      }
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.length;
    }
    return bytes;
  }
  if (typeof (source as unknown as PromiseLike<unknown> | undefined)?.then === "function") {
    // toUint8Array() is async in 6.0: the most likely mistake.
    throw new TypeError(
      "encryptWorkbook() was given a Promise. Pass the bytes themselves: encryptWorkbook(await workbook.toUint8Array(), { password }).",
    );
  }
  throw new TypeError(
    "encryptWorkbook() takes the workbook as a Uint8Array, an ArrayBuffer, a Blob or a ReadableStream.",
  );
}

function tooLarge(size: number) {
  return new RangeError(
    `encryptWorkbook() can encrypt files up to ${MAX_PACKAGE_SIZE} bytes; this one has at least ${size}.`,
  );
}

/**
 * Encrypts a finished .xlsx file so that Excel asks for `password` before opening it.
 *
 * This is ECMA-376 Agile Encryption, the format Excel uses for "Encrypt with Password": AES-256 with
 * a SHA-512 key derived through 100,000 rounds. Unlike sheet and workbook protection, the contents
 * cannot be read without the password.
 *
 * The whole file is held in memory: the result is about the size of the input, and both exist at
 * once. Deriving the key takes roughly half a second to a second, whatever the file size.
 *
 * @example
 * ```ts
 * import { createWorkbook } from "typed-xlsx";
 * import { encryptWorkbook } from "typed-xlsx/encrypt";
 *
 * const workbook = createWorkbook();
 * const bytes = await encryptWorkbook(await workbook.toUint8Array(), { password: "s3cret" });
 * ```
 */
export async function encryptWorkbook(
  source: EncryptWorkbookSource,
  options: EncryptWorkbookOptions,
): Promise<Uint8Array> {
  const password = options?.password;
  if (typeof password !== "string" || password.length === 0) {
    throw new TypeError("encryptWorkbook() needs a non-empty password.");
  }
  if (password.length > MAX_PASSWORD_LENGTH) {
    throw new RangeError(
      `encryptWorkbook(): the password has ${password.length} UTF-16 code units (an emoji counts as 2); Excel accepts at most ${MAX_PASSWORD_LENGTH}.`,
    );
  }
  const bytes = await readSource(source);
  if (bytes.length > MAX_PACKAGE_SIZE) throw tooLarge(bytes.length);
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0) {
    throw new TypeError("encryptWorkbook(): this file is already encrypted.");
  }
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b || bytes[2] !== 0x03 || bytes[3] !== 0x04) {
    throw new TypeError("encryptWorkbook() expects the bytes of an .xlsx file (a ZIP archive).");
  }
  return encryptPackage(bytes, password);
}
