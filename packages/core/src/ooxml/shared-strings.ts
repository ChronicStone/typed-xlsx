import { textElement, xmlDocument, xmlElement } from "./xml";

export interface SharedStringsCollector {
  add(value: string): number;
  count(): number;
  values(): string[];
  /** Marks the current state, so strings added by a batch that fails can be dropped. */
  checkpoint(): number;
  /** Drops every string added since `checkpoint()`. */
  rollback(checkpoint: number): void;
}

export function createSharedStringsCollector(): SharedStringsCollector {
  const index = new Map<string, number>();
  const values: string[] = [];

  return {
    add(value: string) {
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
    values() {
      return [...values];
    },
    checkpoint() {
      return values.length;
    },
    rollback(checkpoint: number) {
      for (let next = checkpoint; next < values.length; next += 1) {
        index.delete(values[next]!);
      }
      values.length = checkpoint;
    },
  };
}

export function writeSharedStringsXml(sharedStrings: SharedStringsCollector) {
  const values = sharedStrings.values();
  const items = values.map((value) => xmlElement("si", undefined, textElement(value)));

  return xmlDocument(
    "sst",
    {
      xmlns: "http://schemas.openxmlformats.org/spreadsheetml/2006/main",
      count: values.length,
      uniqueCount: values.length,
    },
    items,
  );
}
