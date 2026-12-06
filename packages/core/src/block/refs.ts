import type { BlockAggregate, BlockAggregateName, BlockRefs } from "./types";

/** Aggregates of one column. Checks against the rendered columns happen when the workbook is written. */
export function createBlockColumn(sheet: string, table: string, column: string) {
  const aggregate = (name: BlockAggregateName) => (): BlockAggregate => ({
    kind: "block-aggregate",
    source: { sheet, table },
    column,
    aggregate: name,
  });
  return {
    sum: aggregate("sum"),
    average: aggregate("average"),
    count: aggregate("count"),
    min: aggregate("min"),
    max: aggregate("max"),
  };
}

/** Runtime refs handed to block callbacks. */
export function createBlockRefs(currentSheet: string): BlockRefs<any, string> {
  const sheetRefs = (sheet: string) => ({
    table: (table: string) => ({
      column: (column: string) => createBlockColumn(sheet, table, column),
    }),
  });
  return {
    ...sheetRefs(currentSheet),
    sheet: (sheetName: string) => sheetRefs(sheetName),
  } as unknown as BlockRefs<any, string>;
}

export function isBlockAggregate(value: unknown): value is BlockAggregate {
  return (
    typeof value === "object" &&
    value !== null &&
    (value as { kind?: unknown }).kind === "block-aggregate"
  );
}
