import type { FontStyle } from "./styles/types";

// Private brand, as for formula cells: only values built by `richText` are written as runs.
const RICH_TEXT = Symbol("typed-xlsx.rich-text");

/** A piece of text with its own font. Font options missing from a run come from the cell's style. */
export interface RichTextRun {
  text: string;
  font?: FontStyle;
}

/** Text made of runs, each with its own font. Build it with `richText(...)`. */
export interface RichText {
  readonly kind: "rich-text";
  readonly runs: readonly RichTextRun[];
  /** The runs' text joined, as it reads in the cell. */
  readonly text: string;
  readonly [RICH_TEXT]: true;
}

class BrandedRichText implements RichText {
  readonly kind = "rich-text";
  readonly runs: readonly RichTextRun[];
  readonly text: string;

  get [RICH_TEXT](): true {
    return true;
  }

  constructor(runs: readonly RichTextRun[]) {
    this.runs = runs;
    this.text = runs.map((run) => run.text).join("");
  }

  toString() {
    return this.text;
  }
}

/**
 * Text with several fonts in one cell. A plain string is a run in the cell's own font.
 *
 * @example
 * richText([{ text: "Overdue", font: { bold: true, color: { rgb: "B91C1C" } } }, " since 3 days"])
 */
export function richText(runs: ReadonlyArray<string | RichTextRun>): RichText {
  return new BrandedRichText(
    runs
      .map((run) => (typeof run === "string" ? { text: run } : { text: run.text, font: run.font }))
      .filter((run) => run.text.length > 0),
  );
}

export function isRichText(value: unknown): value is RichText {
  return typeof value === "object" && value !== null && RICH_TEXT in value;
}
