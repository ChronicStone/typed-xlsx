import { textElement, xmlDocument } from "./xml";

export interface SharedStringsCollector {
  /**
   * Records one cell that references `value` and returns the value's index, or `-1` when the table
   * is full and `value` is not in it yet. The caller then writes the string inline.
   */
  add(value: string): number;
  /** Records another reference to a string whose shared-string index is already known. */
  bumpReference(): void;
  /** Number of distinct strings (`uniqueCount`). */
  count(): number;
  /** Number of cells that reference a shared string (`count`). */
  references(): number;
  values(): string[];
  /** Marks the current state, so strings added by a batch that fails can be dropped. */
  checkpoint(): SharedStringsCheckpoint;
  /** Drops every string and reference added since `checkpoint()`. */
  rollback(checkpoint: SharedStringsCheckpoint): void;
}

export interface SharedStringsCheckpoint {
  values: number;
  references: number;
  characters: number;
}

export interface SharedStringsLimits {
  /** Most distinct strings the table holds. */
  maxUnique?: number;
  /** Most characters, summed over the distinct strings, the table holds. */
  maxChars?: number;
}

/**
 * The table of distinct strings. With limits, it stops taking new strings once either is reached,
 * so memory stays bounded; strings already in it keep being shared.
 */
export function createSharedStringsCollector(
  limits: SharedStringsLimits = {},
): SharedStringsCollector {
  const maxUnique = limits.maxUnique ?? Number.POSITIVE_INFINITY;
  const maxChars = limits.maxChars ?? Number.POSITIVE_INFINITY;
  if (maxUnique <= 0 || maxChars <= 0) {
    return {
      add: () => -1,
      bumpReference() {},
      count: () => 0,
      references: () => 0,
      values: () => [],
      checkpoint: () => ({ values: 0, references: 0, characters: 0 }),
      rollback() {},
    };
  }
  const index = new Map<string, number>();
  const values: string[] = [];
  let references = 0;
  let characters = 0;

  return {
    add(value: string) {
      const existing = index.get(value);
      if (existing !== undefined) {
        references += 1;
        return existing;
      }
      if (values.length >= maxUnique || characters + value.length > maxChars) return -1;

      const next = values.length;
      values.push(value);
      index.set(value, next);
      characters += value.length;
      references += 1;
      return next;
    },
    bumpReference() {
      references += 1;
    },
    count() {
      return values.length;
    },
    references() {
      return references;
    },
    values() {
      return [...values];
    },
    checkpoint() {
      return { values: values.length, references, characters };
    },
    rollback(checkpoint) {
      for (let next = checkpoint.values; next < values.length; next += 1) {
        index.delete(values[next]!);
      }
      values.length = checkpoint.values;
      references = checkpoint.references;
      characters = checkpoint.characters;
    },
  };
}

const SHARED_STRINGS_CHUNK_CHARACTERS = 64 * 1024;

/** `sharedStrings.xml` as text chunks of about 64K characters, so a large table is never one string. */
export function* writeSharedStringsXmlChunks(sharedStrings: SharedStringsCollector) {
  const values = sharedStrings.values();
  const closing = "</sst>";
  const document = xmlDocument(
    "sst",
    {
      xmlns: "http://schemas.openxmlformats.org/spreadsheetml/2006/main",
      count: sharedStrings.references(),
      uniqueCount: values.length,
    },
    "",
  );
  let chunk = document.slice(0, -closing.length);

  for (const value of values) {
    chunk += `<si>${textElement(value)}</si>`;
    if (chunk.length >= SHARED_STRINGS_CHUNK_CHARACTERS) {
      yield chunk;
      chunk = "";
    }
  }

  yield chunk + closing;
}

export function writeSharedStringsXml(sharedStrings: SharedStringsCollector) {
  return [...writeSharedStringsXmlChunks(sharedStrings)].join("");
}
