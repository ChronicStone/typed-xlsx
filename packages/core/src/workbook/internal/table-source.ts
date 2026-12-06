/**
 * What the `tables` option of `.table()` binds: a table of the workbook, named by its sheet and id
 * in a buffered workbook (`refs.sheet("Rates").table("fx")`), or a streamed table itself.
 */
const TABLE_SOURCE = Symbol("typed-xlsx.table-source");

export interface TableSourceRef {
  sheet: string;
  table: string;
}

/** Marks `target` as a table `tables` can bind. */
export function withTableSource<TTarget extends object>(target: TTarget, source: unknown): TTarget {
  Object.defineProperty(target, TABLE_SOURCE, { value: source, enumerable: false });
  return target;
}

export function tableSourceOf(value: unknown): unknown {
  return typeof value === "object" && value !== null
    ? (value as { [TABLE_SOURCE]?: unknown })[TABLE_SOURCE]
    : undefined;
}

/** `refs` in the `tables` callback of a buffered workbook: tables declared earlier in the chain. */
export function createTableRefs(currentSheet: string) {
  const sheetRefs = (sheet: string) => ({
    table: (table: string) => withTableSource({}, { sheet, table } satisfies TableSourceRef),
  });
  return { ...sheetRefs(currentSheet), sheet: sheetRefs };
}
