import type { FormulaError } from "../cell-data";
import { inferImageMediaType } from "../image/runtime";
import type { ImageMediaType } from "../image/types";
import { isRichText, type RichText } from "../rich-text";
import type { PrimitiveCellValue } from "../schema/builder";
import type { SpreadsheetTheme } from "../styles/theme";
import { EXCEL_MAX_COLUMNS } from "../workbook/internal/limits";
import type { BlockPartStyles } from "./grid";
import type { FormulaExpr } from "../formula/expr";
import type { BoundTable } from "../workbook/internal/cross-table";
import { isBlockFormula } from "./refs";
import type { BlockField, BlockKpi, BlockLogo, BlockSpec, BlockStyles } from "./types";

export type BlockSide = "above" | "below" | "leftOf" | "rightOf";

export interface BlockLogoPlan {
  data: Uint8Array;
  mediaType: ImageMediaType;
  width: number;
  height: number;
  alt?: string;
}

/** The cell a KPI formula writes, once the tables it reads are known. */
export interface BlockKpiCell {
  /** The formula, with placeholders for the ranges of report tables until they are placed. */
  formula: string;
  /** The value Excel computes, when it is certain; `undefined` stores none. */
  value: PrimitiveCellValue | undefined;
  /** Set instead of `value` when Excel computes an error, such as `#DIV/0!`. */
  error?: FormulaError;
  /** Whether the file stores `value` with the formula (`formulaValues`). */
  store: boolean;
}

export interface BlockKpiPlan {
  label: string;
  /** A static value; `undefined` for a formula. */
  value: PrimitiveCellValue;
  /** The formula, for a KPI Excel computes. */
  formula?: FormulaExpr<string, string>;
  format?: string;
  style?: BlockKpi["style"];
}

/** A block as declared, checked. */
export interface BlockPlan {
  id: string;
  place?: { side: BlockSide; target: string };
  /** Tables declared on the sheet before this block: its slot in the layout when it has no place. */
  tablesBefore: number;
  width?: number;
  kpisPerRow?: number;
  logo?: BlockLogoPlan;
  title?: string | RichText;
  subtitle?: string | RichText;
  fields: BlockField[];
  kpis: BlockKpiPlan[];
  theme?: SpreadsheetTheme;
  style?: BlockStyles;
  /** Cells of the KPI formulas, by KPI index, filled when the workbook is written. */
  kpiCells?: Map<number, BlockKpiCell>;
  /** Tables a streamed block's KPIs read, by KPI index then table name, bound when declared. */
  kpiBindings?: Map<number, Map<string, BoundTable>>;
  /** Styles of its parts, resolved when the workbook is written, once its theme is known. */
  partStyles?: BlockPartStyles;
}

const SIDES: readonly BlockSide[] = ["above", "below", "leftOf", "rightOf"];
const BLOCK_KEYS = new Set<string>([
  "place",
  "logo",
  "title",
  "subtitle",
  "fields",
  "kpis",
  "width",
  "kpisPerRow",
  "theme",
  "style",
]);
const DEFAULT_LOGO_HEIGHT = 40;

function fail(id: string, message: string): never {
  throw new Error(`Block "${id}": ${message}`);
}

function assertPositiveInteger(id: string, name: string, value: unknown, max: number) {
  if (value === undefined) return;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > max) {
    fail(id, `${name} must be a whole number from 1 to ${max}, got ${String(value)}.`);
  }
}

function assertText(id: string, name: string, value: unknown) {
  if (value === undefined) return;
  if (typeof value !== "string" && !isRichText(value)) {
    fail(id, `${name} must be text, got ${typeof value}.`);
  }
}

function isStaticValue(value: unknown): value is PrimitiveCellValue {
  return (
    value === null ||
    typeof value === "string" ||
    typeof value === "boolean" ||
    (typeof value === "number" && Number.isFinite(value)) ||
    (value instanceof Date && !Number.isNaN(value.getTime()))
  );
}

function planPlace(id: string, place: unknown, declared: ReadonlySet<string>, sheet: string) {
  if (place === undefined) return undefined;
  const entries =
    typeof place === "object" && place !== null
      ? Object.entries(place).filter(([, target]) => target !== undefined)
      : [];
  const [entry] = entries;
  if (entries.length !== 1 || !SIDES.includes(entry![0] as BlockSide)) {
    fail(id, `place takes one of above, below, leftOf or rightOf, such as { above: "orders" }.`);
  }
  const [side, target] = entry as [BlockSide, unknown];
  if (typeof target !== "string" || !declared.has(target)) {
    fail(
      id,
      `place.${side} must name a table or block declared before it on sheet "${sheet}", got ${JSON.stringify(target)}.${declared.size > 0 ? ` Declared: ${[...declared].join(", ")}.` : ""}`,
    );
  }
  return { side, target };
}

/** Width and height of a PNG or JPEG, read from its header. */
export function readImageSize(data: Uint8Array, mediaType: ImageMediaType) {
  if (mediaType === "image/png") {
    if (data.length < 24) return undefined;
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    return { width: view.getUint32(16), height: view.getUint32(20) };
  }
  let offset = 2;
  while (offset + 9 < data.length) {
    if (data[offset] !== 0xff) return undefined;
    const marker = data[offset + 1]!;
    const length = (data[offset + 2]! << 8) | data[offset + 3]!;
    // Start-of-frame markers hold the size; C4, C8 and CC are other segments.
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return {
        height: (data[offset + 5]! << 8) | data[offset + 6]!,
        width: (data[offset + 7]! << 8) | data[offset + 8]!,
      };
    }
    offset += 2 + length;
  }
  return undefined;
}

function planLogo(id: string, logo: BlockLogo | undefined): BlockLogoPlan | undefined {
  if (logo === undefined) return undefined;
  const data =
    logo?.data instanceof Uint8Array
      ? logo.data
      : logo?.data instanceof ArrayBuffer
        ? new Uint8Array(logo.data)
        : fail(id, "logo.data must be the image bytes, as a Uint8Array or an ArrayBuffer.");
  const mediaType =
    logo.mediaType ??
    inferImageMediaType(data) ??
    fail(id, "the logo is not a PNG or JPEG. Pass logo.mediaType if it is one.");
  for (const name of ["width", "height"] as const) {
    const value = logo[name];
    if (value !== undefined && !(typeof value === "number" && value > 0 && value <= 2000)) {
      fail(id, `logo.${name} must be a number of pixels from 1 to 2000, got ${String(value)}.`);
    }
  }
  const height = logo.height ?? DEFAULT_LOGO_HEIGHT;
  const natural = readImageSize(data, mediaType);
  const width =
    logo.width ??
    (natural && natural.height > 0
      ? Math.round((natural.width / natural.height) * height)
      : height);
  return { data, mediaType, width, height, ...(logo.alt ? { alt: logo.alt } : {}) };
}

function planField(id: string, field: BlockField, index: number): BlockField {
  if (typeof field !== "object" || field === null) fail(id, `fields[${index}] must be an object.`);
  if (typeof field.label !== "string") fail(id, `fields[${index}].label must be text.`);
  if (!isStaticValue(field.value)) {
    fail(id, `fields[${index}].value must be text, a number, a boolean, a date or null.`);
  }
  return field;
}

function planKpi(id: string, kpi: BlockKpi, index: number): BlockKpiPlan {
  if (typeof kpi !== "object" || kpi === null) fail(id, `kpis[${index}] must be an object.`);
  if (typeof kpi.label !== "string") fail(id, `kpis[${index}].label must be text.`);
  if (isBlockFormula(kpi.value)) {
    const { value, ...rest } = kpi;
    const formula = value.toExpr();
    if (!isWholeExpr(formula)) {
      fail(
        id,
        `KPI "${kpi.label}": its formula passes a table column where a single value is expected, such as lookup({ is }) or countIf(…). Aggregate the column first, such as .sum() or .countA(), or pass a value.`,
      );
    }
    return { ...rest, value: null, formula };
  }
  if (!isStaticValue(kpi.value)) {
    fail(
      id,
      `kpis[${index}].value must be a value or a formula such as refs.table("orders").column("total").sum().`,
    );
  }
  return kpi as BlockKpiPlan;
}

/** Checks a block's options as they are declared, naming the block in every error. */
export function planBlock(params: {
  id: string;
  spec: BlockSpec;
  sheet: string;
  /** Tables and blocks declared on the sheet so far, which `place` can name. */
  declared: ReadonlySet<string>;
  tablesBefore: number;
}): BlockPlan {
  const { id, spec } = params;
  if (typeof spec !== "object" || spec === null) {
    fail(id, 'the callback must return the block\'s options, such as { title: "Sales" }.');
  }
  if (params.declared.has(id)) fail(id, `"${id}" is already used on sheet "${params.sheet}".`);
  for (const key of Object.keys(spec)) {
    if (!BLOCK_KEYS.has(key)) {
      fail(id, `'${key}' is not a block option. Options: ${[...BLOCK_KEYS].join(", ")}.`);
    }
  }
  assertText(id, "title", spec.title);
  assertText(id, "subtitle", spec.subtitle);
  assertPositiveInteger(id, "width", spec.width, EXCEL_MAX_COLUMNS);
  assertPositiveInteger(id, "kpisPerRow", spec.kpisPerRow, EXCEL_MAX_COLUMNS);
  if (spec.fields !== undefined && !Array.isArray(spec.fields)) fail(id, "fields must be a list.");
  if (spec.kpis !== undefined && !Array.isArray(spec.kpis)) fail(id, "kpis must be a list.");

  const fields = (spec.fields ?? []).map((field, index) => planField(id, field, index));
  const kpis = (spec.kpis ?? []).map((kpi, index) => planKpi(id, kpi, index));
  const logo = planLogo(id, spec.logo);
  const title = spec.title === "" ? undefined : spec.title;
  const subtitle = spec.subtitle === "" ? undefined : spec.subtitle;
  if (!logo && title === undefined && subtitle === undefined && !fields.length && !kpis.length) {
    fail(id, "it has nothing to show. Give it a logo, a title, a subtitle, fields or kpis.");
  }
  if (fields.length > 0 && spec.width === 1) {
    fail(id, "fields need a label column and a value column, so width must be at least 2.");
  }

  return {
    id,
    ...(spec.place !== undefined
      ? { place: planPlace(id, spec.place, params.declared, params.sheet) }
      : {}),
    tablesBefore: params.tablesBefore,
    ...(spec.width !== undefined ? { width: spec.width } : {}),
    ...(spec.kpisPerRow !== undefined ? { kpisPerRow: spec.kpisPerRow } : {}),
    ...(logo ? { logo } : {}),
    ...(title !== undefined ? { title } : {}),
    ...(subtitle !== undefined ? { subtitle } : {}),
    fields,
    kpis,
    ...(spec.theme ? { theme: spec.theme } : {}),
    ...(spec.style ? { style: spec.style } : {}),
  };
}

const EXPR_KINDS = new Set([
  "literal",
  "ref",
  "series",
  "collection-aggregate",
  "scope-aggregate",
  "binary",
  "function",
  "table-range",
  "summary-ref",
]);

/**
 * Whether every node of a KPI formula is an expression. A table column object passed where a value
 * is expected (from JavaScript, or through a cast) is not, and would fail deep in the writer.
 */
function isWholeExpr(expr: unknown): boolean {
  if (typeof expr !== "object" || expr === null) return false;
  const node = expr as { kind?: unknown; args?: unknown[]; left?: unknown; right?: unknown };
  if (typeof node.kind !== "string" || !EXPR_KINDS.has(node.kind)) return false;
  if (node.kind === "function") return (node.args ?? []).every(isWholeExpr);
  if (node.kind === "binary") return isWholeExpr(node.left) && isWholeExpr(node.right);
  return true;
}
