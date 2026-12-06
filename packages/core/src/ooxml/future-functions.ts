import type { WorkbookDefinedName } from "../workbook/internal/sheet-setup";

/**
 * Excel declares every function newer than Excel 2007 that a file uses (`_xlfn.IFNA`,
 * `_xlfn.XLOOKUP`, ...) as a hidden defined name whose value is `#NAME?`. Without those names,
 * Excel 16 rejects a file where such a formula reads a cell whose own formula uses one: it offers
 * to repair the file and strips the formulas (measured in Excel 16 for Mac with `_xlfn.IFNA`).
 */
const FUTURE_CALL = /_xlfn\.([A-Za-z0-9_.]+)\(/g;

/**
 * An Excel function name after `_xlfn.`: `IFNA`, `STDEV.S`, `_xlws.SORT`. Text that only looks
 * like a call (`_xlfn..(`, `_xlfn.9X(` in a header) must not become a defined name, since an
 * invalid one could itself make Excel repair the file.
 */
const FUNCTION_NAME = /^(?:_xl[a-z]+\.)?[A-Z][A-Z0-9_]*(?:\.[A-Z0-9_]+)*$/;

function addName(name: string, into: Set<string>) {
  if (FUNCTION_NAME.test(name)) into.add(`_xlfn.${name}`);
}

/** Adds the `_xlfn.` function names called in `xml` to `into`. */
export function collectFutureFunctionNames(xml: string, into: Set<string>) {
  if (!xml.includes("_xlfn.")) return;
  for (const match of xml.matchAll(FUTURE_CALL)) addName(match[1]!, into);
}

// "_xlfn." in ASCII. Function names are ASCII, so the bytes can be scanned without decoding.
const MARKER = [0x5f, 0x78, 0x6c, 0x66, 0x6e, 0x2e];
const OPEN_PAREN = 0x28;

function isNameByte(byte: number) {
  return (
    (byte >= 0x30 && byte <= 0x39) ||
    (byte >= 0x41 && byte <= 0x5a) ||
    (byte >= 0x61 && byte <= 0x7a) ||
    byte === 0x5f ||
    byte === 0x2e
  );
}

/** Adds the `_xlfn.` function names called in an encoded XML chunk to `into`. */
export function collectFutureFunctionNamesFromBytes(chunk: Uint8Array, into: Set<string>) {
  let index = chunk.indexOf(MARKER[0]!);
  while (index !== -1 && index + MARKER.length < chunk.length) {
    let matches = true;
    for (let offset = 1; offset < MARKER.length; offset += 1) {
      if (chunk[index + offset] !== MARKER[offset]) {
        matches = false;
        break;
      }
    }
    if (matches) {
      const start = index + MARKER.length;
      let end = start;
      while (end < chunk.length && isNameByte(chunk[end]!)) end += 1;
      if (end > start && chunk[end] === OPEN_PAREN) {
        addName(String.fromCharCode(...chunk.subarray(start, end)), into);
      }
      index = chunk.indexOf(MARKER[0]!, end);
    } else {
      index = chunk.indexOf(MARKER[0]!, index + 1);
    }
  }
}

/**
 * Passes a part's chunks through unchanged, adding the `_xlfn.` names they call to `into`. A
 * formula is written inside one row, and a chunk holds whole rows, so a name is never split.
 */
export async function* collectingFutureFunctionNames(
  source: string | Uint8Array | AsyncIterable<Uint8Array>,
  into: Set<string>,
): AsyncIterable<Uint8Array> {
  if (typeof source === "string") {
    collectFutureFunctionNames(source, into);
    yield new TextEncoder().encode(source);
    return;
  }
  if (source instanceof Uint8Array) {
    collectFutureFunctionNamesFromBytes(source, into);
    yield source;
    return;
  }
  for await (const chunk of source) {
    collectFutureFunctionNamesFromBytes(chunk, into);
    yield chunk;
  }
}

/** The hidden `_xlfn.*` names Excel expects for the newer functions a workbook calls. */
export function futureFunctionDefinedNames(names: ReadonlySet<string>): WorkbookDefinedName[] {
  return [...names].sort().map((name) => ({ name, hidden: true, value: "#NAME?" }));
}
