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
import { isBlockFormula, isBlockReducer, type BlockReducer } from "./refs";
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

/** A field or a KPI, checked: a static value, a formula, or a `reduce`. */
export interface BlockValuePlan {
  label: string;
  /** A static value; `null` for a formula or a `reduce`. */
  value: PrimitiveCellValue;
  /** The formula, for a value Excel computes. */
  formula?: FormulaExpr<string, string>;
  /** The reducer, for a value computed in TypeScript over a table's records. */
  reducer?: BlockReducer;
  format?: string;
  style?: BlockKpi["style"];
}

export type BlockKpiPlan = BlockValuePlan;

/** Where a value sits in its block, as messages name it: `kpis[0]`, `fields[2]`. */
export type BlockValueSlot = `${"fields" | "kpis"}[${number}]`;

/** Every field and KPI of a block, with its slot. */
export function blockValues(block: Pick<BlockPlan, "fields" | "kpis">) {
  return [
    ...block.fields.map((item, index) => ({ slot: `fields[${index}]` as BlockValueSlot, item })),
    ...block.kpis.map((item, index) => ({ slot: `kpis[${index}]` as BlockValueSlot, item })),
  ];
}

/** The value a field or KPI shows, once formulas and reducers are computed. */
export function blockDisplayValue(
  block: BlockPlan,
  list: "fields" | "kpis",
  index: number,
): PrimitiveCellValue {
  const item = block[list][index]!;
  const slot: BlockValueSlot = `${list}[${index}]`;
  if (item.formula) return block.formulaCells?.get(slot)?.value ?? null;
  if (item.reducer) return block.reducedValues?.get(slot) ?? null;
  return item.value;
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
  fields: BlockValuePlan[];
  kpis: BlockValuePlan[];
  theme?: SpreadsheetTheme;
  style?: BlockStyles;
  /** Cells of the field and KPI formulas, by slot, filled when the workbook is written. */
  formulaCells?: Map<BlockValueSlot, BlockKpiCell>;
  /** Tables a streamed block's formulas read, by slot then table name, bound when declared. */
  formulaBindings?: Map<BlockValueSlot, Map<string, BoundTable>>;
  /** Accumulators of a streamed block's reducers, by slot, stepped as rows are committed. */
  reducerRuntimes?: Map<BlockValueSlot, { accumulator: unknown }>;
  /** Values of the reducers, by slot, computed when the workbook is written. */
  reducedValues?: Map<BlockValueSlot, PrimitiveCellValue>;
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

/** Checks a field or a KPI: its value is static, a formula or a `reduce`. */
function planValue(
  id: string,
  list: "fields" | "kpis",
  item: BlockField | BlockKpi,
  index: number,
): BlockValuePlan {
  const slot = `${list}[${index}]`;
  if (typeof item !== "object" || item === null) fail(id, `${slot} must be an object.`);
  if (typeof item.label !== "string") fail(id, `${slot}.label must be text.`);
  if (isBlockFormula(item.value)) {
    const { value, ...rest } = item;
    const formula = value.toExpr();
    if (!isWholeExpr(formula)) {
      fail(
        id,
        `${list === "kpis" ? "KPI" : "Field"} "${item.label}": its formula passes a table column where a single value is expected, such as lookup({ is }) or countIf(…). Aggregate the column first, such as .sum() or .countA(), or pass a value.`,
      );
    }
    return { ...rest, value: null, formula };
  }
  if (isBlockReducer(item.value)) {
    const { value, ...rest } = item;
    return { ...rest, value: null, reducer: value };
  }
  if (!isStaticValue(item.value)) {
    fail(
      id,
      `${slot}.value must be text, a number, a boolean, a date, null, a formula such as refs.table("orders").column("total").sum(), or refs.table("orders").reduce(…).`,
    );
  }
  return item as BlockValuePlan;
}

/**
 * The value a reducer gives, checked: what a cell can show. Called once the table's records are
 * all stepped.
 */
export function finishBlockReducer(
  blockId: string,
  slot: BlockValueSlot,
  label: string,
  reducer: BlockReducer,
  accumulator: unknown,
): PrimitiveCellValue {
  let value: unknown;
  try {
    value = reducer.finalize ? reducer.finalize(accumulator) : accumulator;
  } catch (error) {
    throw blockReducerError(blockId, slot, label, error);
  }
  if (value === undefined) return null;
  if (!isStaticValue(value)) {
    fail(
      blockId,
      `${slot} ("${label}"): reduce() gave ${describeValue(value)}, but a cell takes text, a finite number, a boolean, a date or null.${reducer.finalize ? "" : " Add finalize to turn the accumulator into one."}`,
    );
  }
  return value;
}

/** An error a reducer's `init`, `step` or `finalize` threw, naming the block and the value. */
export function blockReducerError(
  blockId: string,
  slot: BlockValueSlot,
  label: string,
  error: unknown,
) {
  return new Error(
    `Block "${blockId}": ${slot} ("${label}"): ${error instanceof Error ? error.message : String(error)}`,
    { cause: error },
  );
}

/** The message for a field or KPI that reads a table the workbook does not have. */
export function missingBlockTableMessage(blockId: string, slot: BlockValueSlot, table: string) {
  return `Block "${blockId}": ${slot} reads ${table}, which is not a table of the workbook. Check the sheet name and the table id.`;
}

function describeValue(value: unknown) {
  if (typeof value === "number") return String(value);
  if (value instanceof Date) return "an invalid date";
  if (Array.isArray(value)) return "an array";
  return typeof value === "object" ? "an object" : `a ${typeof value}`;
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

  const fields = (spec.fields ?? []).map((field, index) => planValue(id, "fields", field, index));
  const kpis = (spec.kpis ?? []).map((kpi, index) => planValue(id, "kpis", kpi, index));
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
