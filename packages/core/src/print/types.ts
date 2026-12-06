/** Paper sizes Excel names in its page setup, mapped to their OOXML codes when written. */
export type PaperSize =
  | "letter"
  | "legal"
  | "tabloid"
  | "ledger"
  | "executive"
  | "A3"
  | "A4"
  | "A5"
  | "B4"
  | "B5";

export const PAPER_SIZE_CODES: Record<PaperSize, number> = {
  letter: 1,
  tabloid: 3,
  ledger: 4,
  legal: 5,
  executive: 7,
  A3: 8,
  A4: 9,
  A5: 11,
  B4: 12,
  B5: 13,
};

/** A value Excel fills in when it prints the page, such as the page number. */
export interface HeaderFooterField {
  readonly kind: "header-footer-field";
  readonly code: "&P" | "&N" | "&D" | "&T" | "&A" | "&F";
}

/**
 * Fields for a printed header or footer. Mix them with plain text:
 * `["Page ", headerFooter.pageNumber, " of ", headerFooter.pageCount]`.
 */
export const headerFooter = {
  /** The current page number. */
  pageNumber: { kind: "header-footer-field", code: "&P" },
  /** The number of printed pages. */
  pageCount: { kind: "header-footer-field", code: "&N" },
  /** The date the sheet is printed. */
  date: { kind: "header-footer-field", code: "&D" },
  /** The time the sheet is printed. */
  time: { kind: "header-footer-field", code: "&T" },
  /** The sheet's name. */
  sheetName: { kind: "header-footer-field", code: "&A" },
  /** The workbook's file name. */
  fileName: { kind: "header-footer-field", code: "&F" },
} as const satisfies Record<string, HeaderFooterField>;

/** Plain text, or text and fields in order. Plain text is printed as written, `&` included. */
export type HeaderFooterText = string | ReadonlyArray<string | HeaderFooterField>;

export interface HeaderFooterSections {
  left?: HeaderFooterText;
  center?: HeaderFooterText;
  right?: HeaderFooterText;
}

/** Page margins in inches. A margin left out keeps Excel's default. */
export interface PrintMargins {
  /** @defaultValue 0.75 */
  top?: number;
  /** @defaultValue 0.75 */
  bottom?: number;
  /** @defaultValue 0.7 */
  left?: number;
  /** @defaultValue 0.7 */
  right?: number;
  /** Distance from the top edge to the header. @defaultValue 0.3 */
  header?: number;
  /** Distance from the bottom edge to the footer. @defaultValue 0.3 */
  footer?: number;
}

/**
 * - `"width"`: every column on one page width; as many pages tall as needed.
 * - `"page"`: the whole sheet on one page.
 * - `{ width, height }`: at most that many pages across and down; `0` leaves a side free.
 */
export type PrintFitTo = "width" | "page" | { width?: number; height?: number };

interface SheetPrintBaseOptions {
  orientation?: "portrait" | "landscape";
  paperSize?: PaperSize;
  margins?: PrintMargins;
  header?: HeaderFooterSections;
  footer?: HeaderFooterSections;
  /**
   * Repeats the first table's header rows at the top of every printed page.
   *
   * `true` repeats the column headers and the group-header bands above them, but not the title:
   * the title prints once, on the first page. `{ includeTitle: true }` repeats the title too.
   * `{ includeBlocks: true }` also repeats the blocks placed above the table (`sheet.block()`),
   * with its title.
   */
  repeatHeaderRows?: boolean | { includeTitle?: boolean; includeBlocks?: boolean };
  /** Prints the cell gridlines. */
  gridLines?: boolean;
  /** Prints the row numbers and column letters. */
  headings?: boolean;
  /** Centers the printed area on the page. */
  center?: { horizontal?: boolean; vertical?: boolean };
  /**
   * Prints only these tables and blocks of the sheet, by id. Several ids print one rectangle around them all
   * (Excel would print separate areas on separate pages). Written as the sheet's `Print_Area`.
   */
  area?: readonly string[];
  /** Manual page breaks. `after: ["invoices"]` starts a new page below that table or block. */
  pageBreaks?: { after?: readonly string[] };
}

/** Page setup for printing a sheet. `fitTo` and `scale` are two ways to size it: pick one. */
export type SheetPrintOptions = SheetPrintBaseOptions &
  (
    | { fitTo?: PrintFitTo; scale?: never }
    | {
        /** Print zoom in percent, from 10 to 400. */
        scale?: number;
        fitTo?: never;
      }
  );

export type SheetVisibility = "visible" | "hidden" | "veryHidden";
