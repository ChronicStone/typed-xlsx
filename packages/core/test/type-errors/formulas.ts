import { createExcelSchema } from "typed-xlsx";

type Row = { qty: number; price: number; name: string; due: Date; lines: number[] };

// ── Valid helpers keep compiling ─────────────────────────────────────────────

createExcelSchema<Row>()
  .column("qty", { accessor: "qty" })
  .column("name", { accessor: "name" })
  .column("line", { accessor: (row) => row.lines })
  .column("a", { formula: ({ refs, fx }) => fx.ifError(refs.column("qty").div(2), 0) })
  .column("b", { formula: ({ refs, fx }) => fx.concat(fx.upper(refs.column("name")), "!") })
  .column("c", { formula: ({ row }) => row.series("line").countIf(">0"), expansion: "single" })
  .column("d", { formula: ({ fx, row }) => fx.call("STDEV.S", row.series("line")) })
  .column("e", { formula: ({ fx, refs }) => fx.if(fx.call("ISNUMBER", refs.column("qty")), 1, 0) })
  .column("f", {
    accessor: "price",
    summary: (summary) => [summary.formula(({ column, fx }) => fx.call("MEDIAN", column.cells()))],
  });

// ── Column ids stay checked inside helpers and fx.call ───────────────────────

createExcelSchema<Row>()
  .column("qty", { accessor: "qty" })
  // @error "qtyy": '"qtyy"' is not assignable to parameter of type '"qty"'
  .column("a", { formula: ({ refs, fx }) => fx.roundUp(refs.column("qtyy"), 2) })
  // @error "qtyy": '"qtyy"' is not assignable to parameter of type '"qty" | "a"'
  .column("b", { formula: ({ refs, fx }) => fx.call("SIGN", refs.column("qtyy")) })
  // @error "qtyy": '"qtyy"' is not assignable to parameter of type '"qty" | "a" | "b"'
  .column("c", { formula: ({ row }) => row.series("qtyy").countA() });

// ── Wrong number of arguments ────────────────────────────────────────────────

createExcelSchema<Row>()
  .column("qty", { accessor: "qty" })
  // @error ifError: Expected 2 arguments, but got 1.
  .column("a", { formula: ({ refs, fx }) => fx.ifError(refs.column("qty")) })
  // @error date: Expected 3 arguments, but got 2.
  .column("b", { formula: ({ fx }) => fx.date(2026, 1) })
  // @error 0: Expected 0 arguments, but got 1.
  .column("c", { formula: ({ fx }) => fx.today(0) })
  // @error concat: Expected at least 1 arguments, but got 0.
  .column("d", { formula: ({ fx }) => fx.concat() });

// ── fx.call names ────────────────────────────────────────────────────────────

createExcelSchema<Row>()
  .column("qty", { accessor: "qty" })
  // @error "sign": Excel function names are upper-case: write SIGN
  .column("a", { formula: ({ refs, fx }) => fx.call("sign", refs.column("qty")) })
  // @error "FILTER": FILTER returns a spilling array
  .column("b", { formula: ({ refs, fx }) => fx.call("FILTER", refs.column("qty")) })
  // @error "_xlfn.xlookup": write _xlfn.XLOOKUP
  .column("d", { formula: ({ refs, fx }) => fx.call("_xlfn.xlookup", refs.column("qty")) })
  // @error "_xlfn.UNIQUE": UNIQUE returns a spilling array
  .column("c", { formula: ({ refs, fx }) => fx.call("_xlfn.UNIQUE", refs.column("qty")) });

// ── Range helpers only exist on ranges ───────────────────────────────────────

createExcelSchema<Row>()
  .group("g", (g) => g.column("qty", { accessor: "qty" }))
  // @error countIf: Property 'countIf' does not exist
  .column("a", { formula: ({ refs, fx }) => fx.countIf(refs.group("g"), ">0") });

createExcelSchema<Row>({ mode: "excel-table" })
  .column("line", { accessor: "qty" })
  // @error "line": row.series(...) is only available in report-mode formula columns
  .column("a", { formula: ({ row }) => row.series("line").countA() });

createExcelSchema<Row>()
  .column("qty", { accessor: "qty" })
  .column("a", {
    accessor: "price",
    conditionalStyle: (rule) =>
      // @error "qty": row.series(...) is only available in report-mode formula columns
      rule.when(({ row }) => row.series("qty").countA().gt(0), { font: { bold: true } }),
  });

// ── Group callbacks without `return` ─────────────────────────────────────────

createExcelSchema<Row>()
  .group("g", (g) => {
    g.column("inner", { accessor: "qty" });
  })
  // @error "inner": columns inside a .group() count only when its callback returns the builder
  .column("a", { formula: ({ refs }) => refs.column("inner").mul(2) });
