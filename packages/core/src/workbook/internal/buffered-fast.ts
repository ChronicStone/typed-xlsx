import { concatChunks, frameDeflatedBody, updateCrc32, type DeflatePool } from "../../archive/zip";
import {
  createFormulaRangeStats,
  stepFormulaRangeStats,
  type FormulaRangeStats,
} from "../../formula/evaluate";
import { collectFutureFunctionNames } from "../../ooxml/future-functions";
import type { SharedStringsCollector } from "../../ooxml/shared-strings";
import {
  compileTable,
  encodeUtf8,
  initCompiledWidthState,
  readTransformedValue,
  tryEvaluateSingleRow,
  writeCompiledSingleRow,
  XmlChunkWriter,
} from "../../planner/compiled";
import type { TableBodyStyles } from "../../styles/body";
import type { StylesCollector } from "../../styles/collector";
import type { BufferedTablePlan } from "../types";
import type { TextOverflowPolicy } from "./limits";

export function compileFlatBody<T extends object>(
  options: Parameters<typeof compileTable<T>>[0],
  rows: readonly T[],
) {
  if (!rows.length || !options.columns.length) return undefined;
  for (const column of options.columns) {
    if (
      column.image ||
      column.hyperlink ||
      column.note ||
      column.totalsRow ||
      column.summary?.some((summary) => !summary.formula)
    )
      return undefined;
  }
  const compiled = compileTable(options);
  if (!compiled.canUseSingleRowFastPath) return undefined;
  const preparedColumns: Array<unknown[] | undefined> = compiled.columns.map((column) =>
    !column.hasFormula && (column.accessorKind === "fn" || column.hasTransform) ? [] : undefined,
  );
  const inputs = compiled.columns.filter((column) => !column.hasFormula);
  for (let index = 0; index < rows.length; index++) {
    const row = rows[index]!;
    for (let k = 0; k < inputs.length; k++) {
      const column = inputs[k]!;
      const cache = preparedColumns[column.index];
      let value: unknown;
      if (cache) {
        value = readTransformedValue(column, row, index, options.ctx);
        cache.push(Array.isArray(value) && value.length === 1 ? value[0] : value);
      } else if (column.accessorKind === "key") {
        value =
          row && typeof row === "object"
            ? (row as Record<string, unknown>)[column.accessorKey!]
            : undefined;
      } else {
        value = readTransformedValue(column, row, index, options.ctx);
      }
      if (Array.isArray(value) && value.length !== 1) return { preparedColumns };
    }
  }
  return { compiledBody: { compiled, rowCount: rows.length, preparedColumns } };
}

export function writeFlatBody<T extends object>(params: {
  compression?: DeflatePool;
  table: BufferedTablePlan<T>;
  body: NonNullable<BufferedTablePlan<T>["compiledBody"]>;
  bodyStartRow: number;
  sharedStrings: SharedStringsCollector;
  bodyStyles: TableBodyStyles;
  styles: StylesCollector;
  textOverflow?: TextOverflowPolicy;
  rangeStats: Map<number, FormulaRangeStats>;
}) {
  const {
    table,
    body: { compiled, preparedColumns },
    bodyStartRow,
    sharedStrings,
    bodyStyles,
    styles,
    textOverflow,
    rangeStats,
  } = params;
  const { columns, stats } = table.planner;
  const { widths, widthCapped, numericTextFlags } = initCompiledWidthState(
    columns,
    stats.columnWidths,
  );
  const storeFormulaValues = !!table.excelTable || !!table.storeFormulaValues;
  const futureFunctions = new Set<string>();
  const summaries = [];
  for (const column of compiled.columns) {
    if (column.singleRowFormula)
      collectFutureFunctionNames(column.singleRowFormula(0), futureFunctions);
    if (storeFormulaValues && column.column.summary?.length) {
      const summaryStats = createFormulaRangeStats();
      rangeStats.set(column.index, summaryStats);
      summaries.push({ index: column.index, stats: summaryStats });
    }
  }
  const writer = new XmlChunkWriter(params.compression ? COMPRESSION_BLOCK_BYTES : 64 * 1024);
  const chunks = new WorksheetBody(params.compression);
  const fontOfStyle = (index: number | undefined) => styles.fontOfStyle(index);
  const defaultRowHeight = table.defaults?.rowHeight ?? 0;
  for (let index = 0; index < table.records.length; index++) {
    const row = table.records[index]!;
    const sheetRowNumber = bodyStartRow + index + 1;
    const single = tryEvaluateSingleRow(
      compiled,
      row,
      index,
      sheetRowNumber - 2,
      table.context,
      textOverflow,
      storeFormulaValues,
      preparedColumns,
    );
    if (!single) throw new Error("A buffered row changed shape during export.");
    for (const summary of summaries)
      stepFormulaRangeStats(summary.stats, compiled.rowValues[summary.index] ?? null);
    writeCompiledSingleRow(
      writer,
      chunks,
      compiled,
      row,
      index,
      sheetRowNumber,
      table.context,
      sharedStrings,
      bodyStyles,
      textOverflow,
      defaultRowHeight,
      widths,
      widthCapped,
      numericTextFlags,
      storeFormulaValues,
      fontOfStyle,
    );
  }
  writer.flush(chunks);
  for (const [index, column] of columns.entries()) {
    stats.columnWidths.set(column.id, widths[index]!);
    if (numericTextFlags[index]) stats.numericTextColumns.add(column.id);
  }
  return { chunks, futureFunctions, bodyStartRow, endRow: bodyStartRow + table.records.length - 1 };
}

const COMPRESSION_BLOCK_BYTES = 1024 * 1024;

class WorksheetBody {
  private readonly pending: Uint8Array[] = [];
  private pendingSize = 0;
  private readonly blocks: Promise<Uint8Array>[] = [];
  private size = 0;
  private checksum = 0;

  constructor(private readonly compression?: DeflatePool) {}

  push(chunk: Uint8Array) {
    this.pending.push(chunk);
    this.pendingSize += chunk.length;
    if (this.compression && this.pendingSize >= COMPRESSION_BLOCK_BYTES)
      this.submit(this.compression);
  }

  private submit(compression: DeflatePool) {
    const bytes = this.pending.length === 1 ? this.pending[0]! : concatChunks(this.pending);
    this.blocks.push(compression.submit(bytes));
    this.size += bytes.length;
    this.checksum = updateCrc32(this.checksum, bytes);
    this.pending.length = 0;
    this.pendingSize = 0;
  }

  finish(prefix: Uint8Array, suffix: Uint8Array) {
    if (!this.compression || !this.blocks.length)
      return concatChunks([prefix, ...this.pending, suffix]);
    if (this.pendingSize) this.submit(this.compression);
    return frameDeflatedBody(prefix, this.read(), suffix, this.size, this.checksum);
  }

  private async *read() {
    for (const block of this.blocks) yield await block;
  }
}

export function encodeFlatWorksheet(
  xml: string,
  headerRows: readonly string[],
  chunks: WorksheetBody,
) {
  const sheetData = "<sheetData>";
  const offset =
    xml.indexOf(sheetData) +
    sheetData.length +
    headerRows.reduce((length, row) => length + row.length, 0);
  return chunks.finish(encodeUtf8(xml.slice(0, offset)), encodeUtf8(xml.slice(offset)));
}
