import { textElement, xmlDocument, xmlElement } from "./xml";

export interface SharedStringsCollector {
  /** Records one cell that references `value` and returns the value's index. */
  add(value: string): number;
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
}

export function createSharedStringsCollector(): SharedStringsCollector {
  const index = new Map<string, number>();
  const values: string[] = [];
  let references = 0;

  return {
    add(value: string) {
      references += 1;
      const existing = index.get(value);
      if (existing !== undefined) return existing;

      const next = values.length;
      values.push(value);
      index.set(value, next);
      return next;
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
      return { values: values.length, references };
    },
    rollback(checkpoint) {
      for (let next = checkpoint.values; next < values.length; next += 1) {
        index.delete(values[next]!);
      }
      values.length = checkpoint.values;
      references = checkpoint.references;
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
    chunk += xmlElement("si", undefined, textElement(value));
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
