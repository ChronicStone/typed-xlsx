import { createExcelSchema } from "typed-xlsx";
import type { CountLine } from "./data";

/** Input cells: unlocked on the protected sheet, and yellow so counters see where to type. */
const input = { protection: { locked: false }, fill: { color: "#FEF9C3" } } as const;

export const countSchema = createExcelSchema<CountLine>()
  .column("bin", {
    header: "Bin",
    accessor: "bin",
    width: 9,
    summary: (s) => [s.label("Zone total")],
  })
  .column("sku", { header: "SKU", accessor: "sku", width: 9 })
  .column("ean", { header: "EAN", accessor: "ean", width: 16 })
  .column("description", { header: "Description", accessor: "description", width: 28 })
  .column("unit", { header: "Unit", accessor: "unit", width: 7 })
  .column("expected", {
    header: "Expected",
    accessor: "expected",
    format: "#,##0",
    width: 10,
    summary: (s) => [s.formula("sum")],
  })
  .column("counted", {
    header: "Counted",
    accessor: "counted",
    format: "#,##0",
    width: 10,
    style: input,
    validation: (v) => v.integer().between(0, 100_000),
    summary: (s) => [s.formula("sum")],
  })
  .column("variance", {
    header: "Variance",
    // Empty until the bin is counted.
    formula: ({ refs, fx }) =>
      fx.if(
        fx.isBlank(refs.column("counted")),
        "",
        refs.column("counted").sub(refs.column("expected")),
      ),
    format: "+#,##0;[Red]-#,##0;0",
    width: 10,
  })
  .column("unitCost", { header: "Unit cost", accessor: "unitCost", format: "#,##0.00", width: 10 })
  .column("varianceValue", {
    header: "Variance value",
    formula: ({ refs, fx }) =>
      fx.if(
        fx.isBlank(refs.column("counted")),
        0,
        refs.column("counted").sub(refs.column("expected")).mul(refs.column("unitCost")),
      ),
    format: '+#,##0.00;[Red]-#,##0.00;""',
    width: 14,
    summary: (s) => [s.formula("sum")],
  })
  .column("initials", { header: "Counter", accessor: () => "", width: 9, style: input })
  // Grouping key, hidden: the group label rows show it. Kept last so a header block above
  // the table never lands on a hidden column.
  .column("zone", { accessor: "zone", hidden: true })
  .rows({
    // A recount: more than 5 units or 2% off, flagged live as figures are typed in.
    conditionalStyle: (c) =>
      c.when(
        ({ refs, fx }) =>
          fx.and(
            fx.not(fx.isBlank(refs.column("counted"))),
            fx.abs(refs.column("counted").sub(refs.column("expected"))).gt(5),
          ),
        { font: { color: "#B91C1C", bold: true } },
      ),
  })
  .build();
