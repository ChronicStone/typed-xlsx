import { encodeFlatWorksheet, writeFlatBody } from "../workbook/internal/buffered-fast";
import type { DeflatePool } from "../archive/zip";
import { resolveRelativeRefs } from "./relative-refs";
import {
  serializeExcelTotalsRowFormula,
  type BufferedSheetPlan,
  type BufferedTablePlan,
} from "../workbook/types";
import { resolveColumnCellStyle, type PlannedCell, type ResolvedColumn } from "../planner/rows";
import type { CellStyle } from "../styles/types";
import type { SchemaContext } from "../schema/builder";
import { StylesCollector } from "../styles/collector";
import { TableBodyStyles } from "../styles/body";
import { serializeCell, toCellRef } from "./cells";
import type { SharedStringsCollector } from "./shared-strings";
import type { TextOverflowPolicy } from "../workbook/internal/limits";
import { numericTextRanges, writeWorksheetIgnoredErrors } from "./ignored-errors";
import { xmlDocument, xmlElement, xmlSelfClosing } from "./xml";
import { estimateCellHeight, getDefaultRowHeight } from "../planner/metrics";
import {
  withTableDefaultGroupHeaderFillerStyle,
  withTableDefaultGroupHeaderStyle,
  withTableDefaultHeaderStyle,
  withTableDefaultTitleStyle,
  withTableDefaultSummaryStyle,
  withTableCellPadding,
  summaryPaddingValue,
} from "../styles/defaults";
import {
  createWorksheetRowNode,
  partitionWorksheetHyperlinks,
  resolveSubRowOutline,
  writeWorksheetFormatProperties,
  type WorksheetRowOutline,
  writeWorksheetAutoFilter,
  writeWorksheetColumns,
  writeWorksheetConditionalFormatting,
  writeWorksheetConditionalFormattingExtension,
  writeWorksheetDataValidations,
  writeWorksheetHyperlinks,
  writeWorksheetProtection,
  writeWorksheetViews,
  writeWorksheetMerges,
  type WorksheetAutoFilterRange,
  type WorksheetColumnDefinition,
} from "./worksheet-parts";
import { writeExcelTableXml, writeWorksheetTableParts, type WorksheetTablePart } from "./table";
import { writeWorksheetDrawing } from "./drawing";
import { createNoteAuthors, writeWorksheetLegacyDrawing, type NoteAuthors } from "./comments";
import { positionHeaderNotes, toWorksheetNote } from "../workbook/internal/notes";
import {
  writeWorksheetPrintSetup,
  writeWorksheetProperties,
  writeWorksheetRowBreaks,
} from "./print";
import { printTargets, resolvePrintRowBreaks } from "../workbook/internal/sheet-setup";
import { worksheetSparklineNamespaceAttributes } from "../sparkline/runtime";
import { missingCoreFeature, type BufferedFeatures } from "../workbook/internal/features";
import {
  groupSummaryRows,
  measureTrailerCellWidth,
  widenColumnForTrailer,
} from "../workbook/internal/summaries";
import { staticColumnNumFmt } from "../planner/metrics";
import { normalizeSummaryInput } from "../summary/builder";
import {
  recordRangesBetween,
  recordRowRanges,
  rowGroupOutlineDepth,
  rowGroupPageBreaks,
  type PlannedRowGroup,
} from "../row-groups/plan";
import {
  RowGroupStyles,
  writeRowGroupHeaderCells,
  writeRowGroupSubtotalCells,
} from "../row-groups/write";
import type { SummaryResolvedValue } from "../summary/runtime";
import { lazySummaryRow, resolveSummaryValue } from "../workbook/internal/summaries";
import { renderSheetBlocks } from "../block/render";
import {
  assertSubRowGroupsOwnTheirRows,
  layoutSheet,
  physicalRowCount,
  positionTableMerges,
  resolveSheetViewFreezePane,
  tableBodyRowCount,
  type PositionedMergeRange,
  type PositionedTable,
} from "../workbook/internal/layout";
import { buildReportChrome, shiftFormulaA1Refs } from "../workbook/internal/report-chrome";
import {
  formulaCell,
  formulaCellResult,
  getCellPrimitiveValue,
  isFormulaCell,
  type CellData,
} from "../cell-data";
import {
  createFormulaRangeStats,
  stepFormulaRangeStats,
  type FormulaRangeStats,
} from "../formula/evaluate";
import {
  excelTotalsRowCellStyle,
  summarizeExcelTotalsRowValues,
} from "../workbook/internal/totals-row";
import {
  fromWorksheetCol,
  materializeSummaryConditionalFormatting,
  toWorksheetCol,
  shiftWorksheetRange,
  upsertWorksheetCells,
  sortWorksheetCells,
} from "../workbook/internal/sheet-geometry";

export function serializeWorksheet(
  sheet: BufferedSheetPlan,
  sharedStrings: SharedStringsCollector,
  styles: StylesCollector,
  startingTableIndex = 0,
  worksheetName = sheet.name,
  extras?: import("../workbook/internal/pivots").WorksheetExtras,
  textOverflow?: TextOverflowPolicy,
  noteAuthors: NoteAuthors = createNoteAuthors(),
  sparklines?: BufferedFeatures["sparklines"],
  /** Fills the placeholders of formulas that read report tables (cross-table formulas). */
  resolveTables: (formula: string, limit?: "validation") => string = (formula) => formula,
  compression?: DeflatePool,
) {
  const rowMap = new WorksheetRowMap();
  const rowHeights = new Map<number, number>();
  const rowOutlines = new Map<number, WorksheetRowOutline>();
  const sheetLayout = layoutSheet({
    layout: sheet.layout,
    tables: sheet.tables,
    blocks: sheet.blocks,
  });
  const positionedTables = sheetLayout.tables;
  assertSubRowGroupsOwnTheirRows(
    worksheetName,
    positionedTables,
    (table) => table.id,
    (table) =>
      table.rowGroups
        ? "groups its rows (groupBy)"
        : table.subRowGroups !== undefined && "groups its sub-rows",
    sheetLayout.blocks,
  );
  const renderedBlocks = renderSheetBlocks({
    blocks: sheetLayout.blocks,
    resolveFormula: (formula) => resolveTables(formula),
    styles,
    sharedStrings,
    textOverflow,
  });
  const merges: PositionedMergeRange[] = [];
  const autoFilter = resolveSheetAutoFilter(positionedTables);
  const tableParts = buildWorksheetTableParts(positionedTables, startingTableIndex, textOverflow);
  const conditionalFormatting = positionedTables.flatMap((positioned) =>
    buildPositionedConditionalFormatting(
      positioned.table.conditionalFormatting,
      positioned.columnOffset,
      positioned.rowOffset + getReportChrome(positioned.table).bodyRowOffset - 1,
    ),
  );
  const dataValidations = positionedTables.flatMap((positioned) =>
    buildPositionedDataValidations(
      positioned.table.dataValidations,
      positioned.columnOffset,
      positioned.rowOffset + getReportChrome(positioned.table).bodyRowOffset - 1,
      positioned.table.crossTables ? resolveTables : undefined,
    ),
  );
  const hyperlinks = positionedTables.flatMap((positioned) =>
    buildPositionedHyperlinks(
      positioned.table.hyperlinks ?? [],
      positioned.columnOffset,
      positioned.rowOffset + getReportChrome(positioned.table).bodyRowOffset - 1,
    ),
  );
  const partitionedHyperlinks = partitionWorksheetHyperlinks(hyperlinks);
  const notes = positionedTables.flatMap((positioned) => {
    const chrome = getReportChrome(positioned.table);
    const bodyRowOffset = positioned.rowOffset + chrome.bodyRowOffset - 1;
    return [
      ...positionHeaderNotes({
        columns: positioned.table.planner.columns,
        headerRow: positioned.rowOffset + chrome.leafHeaderRowOffset,
        columnOffset: positioned.columnOffset,
        authors: noteAuthors,
        textOverflow,
      }),
      ...(positioned.table.notes ?? []).map((note) =>
        toWorksheetNote(
          {
            ...note,
            row: note.row + bodyRowOffset,
            column: note.column + positioned.columnOffset,
          },
          noteAuthors,
          textOverflow,
        ),
      ),
    ];
  });
  const images = [
    ...renderedBlocks.images,
    ...positionedTables.flatMap((positioned) =>
      buildPositionedImages(
        positioned.table.images ?? [],
        positioned.columnOffset,
        positioned.rowOffset + getReportChrome(positioned.table).bodyRowOffset - 1,
      ),
    ),
  ];
  if (
    !sparklines &&
    positionedTables.some((positioned) =>
      positioned.table.planner.columns.some((column) => column.sparkline),
    )
  ) {
    missingCoreFeature("Sparkline columns");
  }
  const sparklineGroups = !sparklines
    ? []
    : positionedTables.flatMap((positioned) =>
        sparklines.buildGroups({
          columns: positioned.table.planner.columns,
          rowStart: positioned.rowOffset + getReportChrome(positioned.table).bodyRowOffset,
          rowEnd:
            positioned.rowOffset +
            getReportChrome(positioned.table).bodyRowOffset +
            physicalRowCount(positioned.table) -
            1,
          ...(positioned.table.rowGroups
            ? {
                rowRanges: recordRowRanges(positioned.table.planner.rows).map(
                  ([start, end]) =>
                    [
                      positioned.rowOffset +
                        getReportChrome(positioned.table).bodyRowOffset +
                        start -
                        1,
                      positioned.rowOffset +
                        getReportChrome(positioned.table).bodyRowOffset +
                        end -
                        1,
                    ] as const,
                ),
              }
            : {}),
          columnOffset: positioned.columnOffset,
          sheetName: worksheetName,
          defaults: positioned.table.defaults?.sparkline,
        }),
      );

  let flatBody: ReturnType<typeof writeFlatBody> | undefined;
  for (const positioned of positionedTables) {
    const chrome = getReportChrome(positioned.table);
    flatBody = writeTableIntoRowMap(
      rowMap,
      rowHeights,
      rowOutlines,
      positioned,
      sharedStrings,
      styles,
      conditionalFormatting,
      textOverflow,
      positioned.table.crossTables ? resolveTables : undefined,
      compression,
    );
    if (chrome.titleMerge) {
      merges.push({
        startRow: positioned.rowOffset + chrome.titleMerge.startRow,
        endRow: positioned.rowOffset + chrome.titleMerge.endRow,
        startCol: positioned.columnOffset + chrome.titleMerge.startCol,
        endCol: positioned.columnOffset + chrome.titleMerge.endCol,
      });
    }
    merges.push(
      ...chrome.groupHeaderMerges.map((merge) => ({
        startRow: positioned.rowOffset + merge.startRow,
        endRow: positioned.rowOffset + merge.endRow,
        startCol: positioned.columnOffset + merge.startCol,
        endCol: positioned.columnOffset + merge.endCol,
      })),
    );
    merges.push(...positionTableMerges(positioned));
  }

  const ignoredErrors = positionedTables.flatMap((positioned) =>
    numericTextRanges({
      columns: positioned.table.planner.columns,
      numericTextColumns: positioned.table.planner.stats.numericTextColumns,
      bodyStartRow: positioned.rowOffset + getReportChrome(positioned.table).bodyRowOffset,
      bodyRowCount: physicalRowCount(positioned.table),
      columnOffset: positioned.columnOffset,
      ...(positioned.table.rowGroups
        ? { recordRanges: recordRowRanges(positioned.table.planner.rows) }
        : {}),
    }),
  );
  for (const [rowIndex, cells] of [...renderedBlocks.cells, ...(extras?.cells ?? [])]) {
    rowMap.unorderedRows.add(rowIndex);
    rowMap.set(rowIndex, [...(rowMap.get(rowIndex) ?? []), ...cells]);
  }
  for (const [rowIndex, height] of renderedBlocks.rowHeights) {
    raiseRowHeight(rowHeights, rowIndex, height);
    // A logo row or the gap above KPI tiles has no cells, but still needs its height.
    if (!rowMap.has(rowIndex)) {
      rowMap.unorderedRows.add(rowIndex);
      rowMap.set(rowIndex, []);
    }
  }
  merges.push(...renderedBlocks.merges);

  const sortedRows = [...rowMap.entries()].sort(([left], [right]) => left - right);
  const rowNodes = sortedRows.map(([rowIndex, cells]) =>
    createWorksheetRowNode(
      rowIndex,
      rowMap.unorderedRows.has(rowIndex) ? sortWorksheetCells(cells) : cells,
      rowHeights.get(rowIndex),
      rowOutlines.get(rowIndex),
    ),
  );
  const groupsRows = sheet.tables.some((table) => table.subRowGroups || table.rowGroups);
  const outlineDepth = Math.max(
    0,
    ...sheet.tables.map((table) =>
      table.rowGroups
        ? rowGroupOutlineDepth(table.rowGroups.length, table.subRowGroups !== undefined)
        : table.subRowGroups
          ? 1
          : 0,
    ),
  );
  const endRow = Math.max(flatBody?.endRow ?? 0, sortedRows.at(-1)?.[0] ?? 0);
  const endCol = positionedTables.reduce(
    (max, positioned) => {
      return Math.max(max, positioned.columnOffset + positioned.width - 1);
    },
    Math.max(extras?.lastCol ?? 0, renderedBlocks.lastCol),
  );

  const dataBarExtension = writeWorksheetConditionalFormattingExtension(
    conditionalFormatting,
    worksheetName,
  );

  const xml = xmlDocument(
    "worksheet",
    {
      xmlns: "http://schemas.openxmlformats.org/spreadsheetml/2006/main",
      "xmlns:r": "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
      ...worksheetSparklineNamespaceAttributes(sparklineGroups.length > 0),
    },
    [
      writeWorksheetProperties({
        tabColor: sheet.view?.tabColor,
        print: sheet.print,
        outline: groupsRows ? { summaryBelow: false } : undefined,
      }),
      xmlSelfClosing("dimension", {
        ref: `A1:${endCol >= 0 ? toWorksheetCol(endCol) : "A"}${endRow + 1}`,
      }),
      writeWorksheetViews(resolveSheetViewFreezePane(sheet.view, positionedTables)),
      writeWorksheetFormatProperties(outlineDepth),
      writeWorksheetColumns(
        mergeWorksheetColumns(
          [...buildWorksheetColumns(positionedTables), ...renderedBlocks.columns],
          extras,
        ),
      ),
      xmlElement("sheetData", undefined, rowNodes),
      writeWorksheetProtection(sheet.protection),
      writeWorksheetAutoFilter(autoFilter),
      writeWorksheetMerges(merges),
      writeWorksheetConditionalFormatting(conditionalFormatting, styles, worksheetName),
      writeWorksheetDataValidations(dataValidations),
      writeWorksheetHyperlinks(partitionedHyperlinks.worksheetHyperlinks),
      writeWorksheetPrintSetup(sheet.print),
      writeWorksheetRowBreaks(
        resolvePrintRowBreaks({
          worksheetName,
          print: sheet.print,
          targets: printTargets(positionedTables, (table) => table.id, sheetLayout.blocks),
          groupBreaks: positionedTables.flatMap((positioned) =>
            positioned.table.rowGroups
              ? rowGroupPageBreaks(
                  positioned.table.planner.rows,
                  positioned.table.rowGroups,
                  positioned.rowOffset + getReportChrome(positioned.table).bodyRowOffset,
                )
              : [],
          ),
        }),
      ),
      writeWorksheetIgnoredErrors(ignoredErrors),
      writeWorksheetDrawing(
        images.length > 0 || (sheet.charts?.length ?? 0) > 0 ? "rIdDrawing1" : undefined,
      ),
      writeWorksheetLegacyDrawing(notes.length > 0),
      writeWorksheetTableParts(tableParts),
      // Data bars are part of typed-xlsx/core, so their extension does not need sparklines.
      sparklines
        ? sparklines.write(sparklineGroups, dataBarExtension)
        : dataBarExtension && `<extLst>${dataBarExtension}</extLst>`,
    ],
  );
  return {
    xml,
    encoded: flatBody
      ? encodeFlatWorksheet(
          xml,
          rowNodes.filter((_, index) => sortedRows[index]![0] < flatBody.bodyStartRow),
          flatBody.chunks,
        )
      : undefined,
    futureFunctions: flatBody?.futureFunctions,
    tableParts,
    hyperlinks: partitionedHyperlinks.worksheetHyperlinks,
    images,
    notes,
  };
}

export function writeWorksheetXml(
  sheet: BufferedSheetPlan,
  sharedStrings: SharedStringsCollector,
  styles: StylesCollector,
) {
  return serializeWorksheet(sheet, sharedStrings, styles).xml;
}

export function buildWorksheetTableParts(
  positionedTables: PositionedTable<BufferedTablePlan<any>>[],
  startingTableIndex = 0,
  textOverflow?: TextOverflowPolicy,
): WorksheetTablePart[] {
  const parts: WorksheetTablePart[] = [];
  let worksheetTableIndex = 0;

  positionedTables.forEach((positioned) => {
    if (!positioned.table.excelTable) {
      return;
    }

    worksheetTableIndex += 1;
    const tableIndex = startingTableIndex + worksheetTableIndex;

    parts.push({
      id: `table${tableIndex}`,
      relId: `rIdTable${worksheetTableIndex}`,
      path: `xl/tables/table${tableIndex}.xml`,
      xml: writeExcelTableXml({
        tableId: tableIndex,
        displayName: positioned.table.excelTable.name,
        reference: {
          startRow: positioned.rowOffset,
          endRow:
            positioned.rowOffset +
            tableBodyRowCount(positioned.table, physicalRowCount(positioned.table)),
          startCol: positioned.columnOffset,
          endCol: positioned.columnOffset + positioned.width - 1,
        },
        columns: positioned.table.planner.columns.map((column) => ({
          id: column.id,
          headerLabel: column.headerLabel,
        })),
        options: positioned.table.excelTable,
        textOverflow,
      }),
    });
  });

  return parts;
}

function resolveSheetAutoFilter(
  positionedTables: PositionedTable<BufferedTablePlan<any>>[],
): WorksheetAutoFilterRange | undefined {
  const autoFilteredTables = positionedTables.filter((positioned) => positioned.table.autoFilter);

  if (autoFilteredTables.length === 0) {
    return undefined;
  }

  if (autoFilteredTables.length > 1) {
    throw new Error(
      "Buffered worksheets can only apply autoFilter to one report table per sheet. Worksheet-level autoFilter supports a single contiguous range; if you need multiple filtered tables on the same sheet, use native Excel tables instead.",
    );
  }

  const positioned = autoFilteredTables[0]!;
  const chrome = getReportChrome(positioned.table);

  return {
    startRow: positioned.rowOffset + chrome.autoFilterRowOffset,
    // The header row through the last body row: summary rows stay out of the filter and its sort.
    endRow: positioned.rowOffset + chrome.bodyRowOffset + physicalRowCount(positioned.table) - 1,
    startCol: positioned.columnOffset,
    endCol: positioned.columnOffset + positioned.width - 1,
  };
}

function buildPositionedHyperlinks(
  hyperlinks: import("../workbook/types").WorksheetHyperlink[],
  columnOffset: number,
  rowOffset: number,
) {
  return hyperlinks.map((hyperlink) => ({
    ...hyperlink,
    ref: shiftRef(hyperlink.ref, columnOffset, rowOffset),
  }));
}

function buildPositionedImages(
  images: import("../workbook/types").WorksheetImage[],
  columnOffset: number,
  rowOffset: number,
) {
  return images.map((image) => ({
    ...image,
    row: image.row + rowOffset,
    column: image.column + columnOffset,
  }));
}

function shiftRef(ref: string, columnOffset: number, rowOffset: number) {
  const match = ref.match(/^([A-Z]+)(\d+)$/);
  if (!match) return ref;
  const [, col, row] = match;
  if (!col || !row) return ref;
  return `${toWorksheetCol(fromWorksheetCol(col) + columnOffset)}${Number(row) + rowOffset}`;
}

/**
 * Side-by-side tables share sheet rows, so a row is as tall as the tallest table needs, whatever
 * order the tables are written in.
 */
function raiseRowHeight(rowHeights: Map<number, number>, rowIndex: number, height: number) {
  rowHeights.set(rowIndex, Math.max(rowHeights.get(rowIndex) ?? 0, height));
}

function writeTableIntoRowMap(
  rowMap: WorksheetRowMap,
  rowHeights: Map<number, number>,
  rowOutlines: Map<number, WorksheetRowOutline>,
  positioned: PositionedTable<BufferedTablePlan<any>>,
  sharedStrings: SharedStringsCollector,
  styles: StylesCollector,
  conditionalFormatting: BufferedTablePlan<any>["conditionalFormatting"],
  textOverflow: TextOverflowPolicy | undefined,
  resolveTables: ((formula: string) => string) | undefined,
  compression?: DeflatePool,
) {
  const { table, rowOffset, columnOffset } = positioned;
  const reportChrome = getReportChrome(table);
  const fontOfStyle = (styleIndex: number | undefined) => styles.fontOfStyle(styleIndex);

  if (table.title) {
    raiseRowHeight(rowHeights, rowOffset, getDefaultRowHeight());
    const titleStyleIndex = styles.addStyle(
      withTableCellPadding(table.defaults, withTableDefaultTitleStyle(table.defaults), table.title),
    );
    writeCells(
      rowMap,
      rowOffset,
      Array.from({ length: positioned.width }, (_, titleColumnIndex) =>
        serializeCell(
          rowOffset,
          columnOffset + titleColumnIndex,
          titleColumnIndex === 0 ? table.title : null,
          sharedStrings,
          titleStyleIndex,
          undefined,
          textOverflow,
          fontOfStyle,
        ),
      ),
    );
  }

  reportChrome.groupHeaderPlaceholders.forEach((cell) => {
    const worksheetRowIndex = rowOffset + cell.rowOffset;
    raiseRowHeight(rowHeights, worksheetRowIndex, getDefaultRowHeight());
    writeCells(rowMap, worksheetRowIndex, [
      serializeCell(
        worksheetRowIndex,
        columnOffset + cell.columnOffset,
        null,
        sharedStrings,
        styles.addStyle(
          withTableCellPadding(
            table.defaults,
            withTableDefaultGroupHeaderFillerStyle(table.defaults),
            null,
          ),
        ),
      ),
    ]);
  });

  reportChrome.groupHeaderCells.forEach((cell) => {
    const worksheetRowIndex = rowOffset + cell.rowOffset;
    raiseRowHeight(rowHeights, worksheetRowIndex, getDefaultRowHeight());
    writeCells(rowMap, worksheetRowIndex, [
      serializeCell(
        worksheetRowIndex,
        columnOffset + cell.columnOffset,
        cell.value,
        sharedStrings,
        styles.addStyle(
          withTableCellPadding(
            table.defaults,
            withTableDefaultGroupHeaderStyle(table.defaults),
            cell.value,
          ),
        ),
        undefined,
        textOverflow,
      ),
    ]);
  });

  raiseRowHeight(rowHeights, rowOffset + reportChrome.leafHeaderRowOffset, getDefaultRowHeight());

  writeCells(
    rowMap,
    rowOffset + reportChrome.leafHeaderRowOffset,
    table.planner.columns.map((column, columnIndex) =>
      serializeCell(
        rowOffset + reportChrome.leafHeaderRowOffset,
        columnOffset + columnIndex,
        column.headerLabel,
        sharedStrings,
        styles.addStyle(
          withTableCellPadding(
            table.defaults,
            withTableDefaultHeaderStyle(table.defaults, column.headerStyle),
            column.headerLabel,
          ),
        ),
        undefined,
        textOverflow,
      ),
    ),
  );

  // The style callback still runs per cell; merging defaults and registering the style only run
  // when a column's resolved style changes.
  const bodyStyles = new TableBodyStyles(
    styles,
    table.defaults,
    table.cellPadding,
    table.planner.columns.map((column) => column.id),
  );

  const bodyStartRow = rowOffset + reportChrome.bodyRowOffset;
  const rowGroupStyles = table.rowGroups
    ? new RowGroupStyles(styles, table.defaults, table.rowGroups)
    : undefined;
  // Detail values of a group's column, folded once per group, for stored subtotal values.
  const groupRangeStats = new Map<object, Map<number, FormulaRangeStats>>();
  const groupColumnStats = (group: PlannedRowGroup) => (columnIndex: number) => {
    let byColumn = groupRangeStats.get(group);
    if (!byColumn) groupRangeStats.set(group, (byColumn = new Map()));
    let stats = byColumn.get(columnIndex);
    if (!stats) {
      stats = createFormulaRangeStats();
      for (let index = group.contentStart; index <= group.contentEnd; index += 1) {
        const row = table.planner.rows[index]!;
        if (!row.group) stepFormulaRangeStats(stats, row.cells[columnIndex]?.value ?? null);
      }
      byColumn.set(columnIndex, stats);
    }
    return stats;
  };
  const groupColumns = table.planner.columns.map((column) => ({
    id: column.id,
    hidden: column.hidden,
    summary: normalizeSummaryInput(column.summary),
  }));

  table.planner.rows.forEach((row, rowIndex) => {
    const sheetRowIndex = bodyStartRow + rowIndex;
    let bodyRowHeight = Math.max(row.height, table.defaults?.rowHeight ?? 0);
    const outline =
      row.outline ??
      resolveSubRowOutline(
        table.subRowGroups,
        row.physicalRowIndex - row.logicalRowStartIndex,
        row.logicalRowHeight,
      );
    if (outline) rowOutlines.set(sheetRowIndex, outline);
    if (row.group) {
      raiseRowHeight(rowHeights, sheetRowIndex, bodyRowHeight);
      const group = row.group.group;
      writeCells(
        rowMap,
        sheetRowIndex,
        row.group.kind === "header"
          ? writeRowGroupHeaderCells({
              group,
              columns: groupColumns,
              row: sheetRowIndex,
              columnOffset,
              styles: rowGroupStyles!,
              sharedStrings,
              textOverflow,
            })
          : writeRowGroupSubtotalCells({
              group,
              summaryIndex: row.group.summaryIndex!,
              columns: groupColumns,
              row: sheetRowIndex,
              startRow: bodyStartRow + group.contentStart,
              endRow: bodyStartRow + group.contentEnd,
              columnOffset,
              styles: rowGroupStyles!,
              sharedStrings,
              textOverflow,
              rangeStats: table.storeFormulaValues ? groupColumnStats(group) : undefined,
              records: () =>
                recordRangesBetween(
                  table.planner.rows,
                  group.contentStart,
                  group.contentEnd,
                  bodyStartRow,
                ),
              conditionalFormatting: (blocks, cellRow, column) =>
                conditionalFormatting?.push(
                  ...materializeSummaryConditionalFormatting(blocks, toCellRef(cellRow, column)),
                ),
              ...(table.crossTables ? { tables: table.crossTables } : {}),
            }),
      );
      return;
    }
    writeCells(
      rowMap,
      sheetRowIndex,
      row.cells.map((cell, columnIndex) => {
        const style = resolveDataCellStyle(table.planner.columns[columnIndex], cell, table.context);
        bodyRowHeight = Math.max(
          bodyRowHeight,
          estimateCellHeight(getCellPrimitiveValue(cell.value), style),
        );
        return serializeCell(
          sheetRowIndex,
          columnOffset + columnIndex,
          isFormulaCell(cell.value)
            ? formulaCell(
                withTables(
                  resolveTables,
                  shiftFormulaA1Refs(
                    cell.value.formula,
                    rowOffset + reportChrome.bodyRowOffset - 1,
                    columnOffset,
                  ),
                ),
                formulaCellResult(cell.value),
              )
            : cell.value,
          sharedStrings,
          bodyStyles.resolve(columnIndex, {
            style,
            hyperlink: cell.hyperlink,
            value: cell.value,
            rowValue: (index) => row.cells[index]?.value,
          }),
          cell.hyperlink,
          textOverflow,
          fontOfStyle,
        );
      }),
    );
    raiseRowHeight(rowHeights, sheetRowIndex, bodyRowHeight);
  });

  const summaryRows = groupSummaryRows(table.summaries);
  // Body cells of a summarized column, folded once for every summary formula over it.
  const rangeStatsByColumn = new Map<number, FormulaRangeStats>();
  const flatBody = table.compiledBody
    ? writeFlatBody({
        compression,
        table,
        body: table.compiledBody,
        bodyStartRow,
        sharedStrings,
        bodyStyles,
        styles,
        textOverflow,
        rangeStats: rangeStatsByColumn,
      })
    : undefined;
  const columnRangeStats = (columnIndex: number) => () => {
    let stats = rangeStatsByColumn.get(columnIndex);
    if (!stats) {
      stats = createFormulaRangeStats();
      for (const row of table.planner.rows) {
        if (!row.group) stepFormulaRangeStats(stats, row.cells[columnIndex]?.value ?? null);
      }
      rangeStatsByColumn.set(columnIndex, stats);
    }
    return stats;
  };
  summaryRows.forEach((summaryRow, summaryRowIndex) => {
    const worksheetRowIndex =
      rowOffset + reportChrome.bodyRowOffset + physicalRowCount(table) + summaryRowIndex;
    raiseRowHeight(rowHeights, worksheetRowIndex, getDefaultRowHeight());
    const summariesByColumn = new Map(summaryRow.map((summary) => [summary.columnId, summary]));
    const summaryRowRefs = {
      row: worksheetRowIndex,
      column: (columnId: string) => {
        const index = table.planner.columns.findIndex((candidate) => candidate.id === columnId);
        return index >= 0 && summariesByColumn.has(columnId) ? columnOffset + index : undefined;
      },
      value: (columnId: string): CellData | undefined =>
        summaryValueOf(columnId) as CellData | undefined,
    };
    const summaryValueOf = lazySummaryRow((columnId): SummaryResolvedValue | undefined => {
      const columnIndex = table.planner.columns.findIndex((candidate) => candidate.id === columnId);
      const column = table.planner.columns[columnIndex];
      const summary = summariesByColumn.get(columnId);
      if (!column || !summary) return undefined;
      return resolveSummaryValue({
        definition: column.summary?.[summary.summaryIndex]!,
        value: summary.value,
        owner: { columnId: column.id, summaryIndex: summary.summaryIndex },
        rangeStats: table.storeFormulaValues ? columnRangeStats(columnIndex) : undefined,
        formulaContext: {
          startRow: rowOffset + reportChrome.bodyRowOffset,
          endRow: rowOffset + reportChrome.bodyRowOffset + physicalRowCount(table) - 1,
          column: columnOffset + columnIndex,
          ...(table.rowGroups
            ? {
                subtotal: {
                  rangeHasSubtotals: table.rowGroups.some((level) => level.subtotals),
                },
              }
            : table.autoFilter
              ? { subtotal: { rangeHasSubtotals: false, recordsOnly: true } }
              : {}),
          get logicalRows() {
            if (flatBody)
              return Array.from({ length: table.rowCount }, (_, index) => ({
                startRow: bodyStartRow + index,
                endRow: bodyStartRow + index,
              }));
            return table.planner.rows
              .filter(
                (row, index, rows) =>
                  !row.group &&
                  (index === 0 || rows[index - 1]?.logicalRowIndex !== row.logicalRowIndex),
              )
              .map((row) => ({
                startRow: rowOffset + reportChrome.bodyRowOffset + row.logicalRowStartIndex,
                endRow:
                  rowOffset +
                  reportChrome.bodyRowOffset +
                  row.logicalRowStartIndex +
                  row.logicalRowHeight -
                  1,
              }));
          },
          summaryRow: summaryRowRefs,
          ...(table.crossTables ? { tables: table.crossTables } : {}),
        },
      });
    });
    writeCells(
      rowMap,
      worksheetRowIndex,
      table.planner.columns.flatMap((column, columnIndex) => {
        const summary = summariesByColumn.get(column.id);
        if (!summary) {
          return [];
        }

        const value = summaryValueOf(column.id)!;
        const style = summary.unstyled
          ? undefined
          : withTableCellPadding(
              table.defaults,
              withTableDefaultSummaryStyle(table.defaults, summary.style),
              summaryPaddingValue(summary.value),
            );
        widenColumnForTrailer(
          table.planner.stats.columnWidths,
          column,
          measureTrailerCellWidth(value, style, staticColumnNumFmt(column)),
        );

        return [
          serializeCell(
            worksheetRowIndex,
            columnOffset + columnIndex,
            resolveTables && isFormulaCell(value)
              ? formulaCell(resolveTables(value.formula), formulaCellResult(value))
              : value,
            sharedStrings,
            style ? styles.addStyle(style) : undefined,
            undefined,
            textOverflow,
          ),
        ];
      }),
    );

    summaryRow.forEach((summary) => {
      const columnIndex = table.planner.columns.findIndex(
        (column) => column.id === summary.columnId,
      );
      if (columnIndex < 0 || !summary.conditionalFormatting) {
        return;
      }

      conditionalFormatting?.push(
        ...materializeSummaryConditionalFormatting(
          summary.conditionalFormatting,
          toCellRef(worksheetRowIndex, columnOffset + columnIndex),
        ),
      );
    });
  });

  if (table.excelTable?.totalsRow) {
    const excelTable = table.excelTable;
    const worksheetRowIndex = rowOffset + 1 + tableBodyRowCount(table, physicalRowCount(table));
    raiseRowHeight(rowHeights, worksheetRowIndex, getDefaultRowHeight());
    writeCells(
      rowMap,
      worksheetRowIndex,
      table.planner.columns.flatMap((column, columnIndex) => {
        const totalsRow = excelTable.totalsRowColumns[columnIndex]?.totalsRow;
        if (!totalsRow) {
          return [];
        }

        const value =
          "label" in totalsRow
            ? totalsRow.label
            : formulaCell(
                serializeExcelTotalsRowFormula(
                  excelTable.name,
                  excelTable.totalsRowColumns[columnIndex]?.headerLabel ?? column.headerLabel,
                  totalsRow.function,
                )!,
                summarizeExcelTotalsRowValues(
                  table.planner.rows.map((row) => {
                    const cell = row.cells.find((candidate) => candidate.columnId === column.id);
                    return cell?.value ?? null;
                  }),
                  totalsRow.function,
                ),
              );
        const style = withTableCellPadding(
          table.defaults,
          withTableDefaultSummaryStyle(table.defaults, excelTotalsRowCellStyle(column, totalsRow)),
          value,
        );
        widenColumnForTrailer(
          table.planner.stats.columnWidths,
          column,
          measureTrailerCellWidth(value, style, staticColumnNumFmt(column)),
        );

        return [
          serializeCell(
            worksheetRowIndex,
            columnOffset + columnIndex,
            value,
            sharedStrings,
            styles.addStyle(style),
            undefined,
            textOverflow,
          ),
        ];
      }),
    );
  }
  return flatBody;
}

function getReportChrome(table: BufferedTablePlan<any>) {
  return table.excelTable
    ? {
        titleRowCount: 0,
        groupHeaderDepth: 0,
        leafHeaderRowOffset: 0,
        headerHeight: 1,
        bodyRowOffset: 1,
        autoFilterRowOffset: 0,
        groupHeaderCells: [],
        groupHeaderPlaceholders: [],
        groupHeaderMerges: [],
        titleMerge: undefined,
      }
    : buildReportChrome({
        columns: table.planner.columns,
        title: table.title,
        render: table.render,
      });
}

function resolveDataCellStyle<T extends object>(
  column: ResolvedColumn<T> | undefined,
  cell: PlannedCell<T>,
  ctx?: SchemaContext,
): CellStyle | undefined {
  if (!column) return undefined;

  return resolveColumnCellStyle({
    column,
    ctx,
    row: cell.sourceRow,
    rowIndex: cell.sourceRowIndex,
    subRowIndex: cell.subRowIndex,
  });
}

function mergeWorksheetColumns(
  columns: WorksheetColumnDefinition[],
  extras?: import("../workbook/internal/pivots").WorksheetExtras,
) {
  // Tables stacked on one sheet and pivots below a table share worksheet columns. Excel needs one
  // non-overlapping <col> per column, so the widest definition wins and neither is cut off.
  const widths = new Map<number, number>();
  // A worksheet column is hidden only when every table that uses it hides it.
  const hidden = new Map<number, boolean>();
  const all: WorksheetColumnDefinition[] = [...columns, ...(extras?.columns ?? [])];
  for (const column of all) {
    widths.set(column.index, Math.max(widths.get(column.index) ?? 0, column.width));
    hidden.set(column.index, (hidden.get(column.index) ?? true) && column.hidden === true);
  }

  return [...widths.entries()]
    .sort(([left], [right]) => left - right)
    .map(([index, width]) => ({ index, width, hidden: hidden.get(index) }));
}

function buildWorksheetColumns(
  positionedTables: PositionedTable<BufferedTablePlan<any>>[],
): WorksheetColumnDefinition[] {
  return positionedTables.flatMap((positioned) =>
    positioned.table.planner.columns.map((column, columnIndex) => {
      const width = positioned.table.planner.stats.columnWidths.get(column.id) ?? column.width ?? 8;
      return {
        index: positioned.columnOffset + columnIndex,
        width,
        hidden: column.hidden,
      };
    }),
  );
}

function buildPositionedConditionalFormatting(
  blocks: BufferedTablePlan<any>["conditionalFormatting"] | undefined,
  columnOffset: number,
  rowOffset: number,
) {
  if (!blocks || blocks.length === 0) {
    return [];
  }

  return blocks.map((block) => {
    const ref = shiftWorksheetRange(block.ref, rowOffset, columnOffset);
    return {
      ...block,
      ref,
      rules: block.rules.map((rule) => ({
        ...rule,
        formula: resolveRelativeRefs(rule.formula, ref, columnOffset),
      })),
    };
  });
}

function buildPositionedDataValidations(
  blocks: BufferedTablePlan<any>["dataValidations"] | undefined,
  columnOffset: number,
  rowOffset: number,
  resolveTables?: (formula: string, limit?: "validation") => string,
) {
  if (!blocks || blocks.length === 0) {
    return [];
  }

  return blocks.map((block) => {
    const ref = shiftWorksheetRange(block.ref, rowOffset, columnOffset);
    return {
      ...block,
      ref,
      formula1: withTables(
        resolveTables,
        resolveRelativeRefs(block.formula1, ref, columnOffset),
        "validation",
      ),
      formula2: withTables(
        resolveTables,
        resolveRelativeRefs(block.formula2, ref, columnOffset),
        "validation",
      ),
    };
  });
}

/** `formula` with its cross-table placeholders filled, when the table reads other tables. */
function withTables<TFormula extends string | undefined>(
  resolveTables: ((formula: string, limit?: "validation") => string) | undefined,
  formula: TFormula,
  limit?: "validation",
): TFormula {
  return (
    resolveTables && formula !== undefined ? resolveTables(formula, limit) : formula
  ) as TFormula;
}

/**
 * Cells per sheet row. Each table write lists its cells in column order, so only rows written more
 * than once (two tables, header cells one by one) or holding pivot cells need sorting.
 */
class WorksheetRowMap extends Map<number, string[]> {
  readonly unorderedRows = new Set<number>();
}

function writeCells(rowMap: WorksheetRowMap, rowIndex: number, cells: string[]) {
  const existing = rowMap.get(rowIndex);
  if (existing) {
    upsertWorksheetCells(existing, cells);
    rowMap.unorderedRows.add(rowIndex);
    return;
  }

  rowMap.set(rowIndex, [...cells]);
}
