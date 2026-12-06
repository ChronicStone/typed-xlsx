import { createExcelSchema } from "typed-xlsx";

type Account = { name: string; q1: number; q2: number };

// ── place names a column, group or dynamic block declared before ────────────

createExcelSchema<Account>()
  .column("account", { accessor: "name" })
  .group("quarters", (group) => group.column("q1", { accessor: "q1" }))
  .dynamic("extra", (builder) => builder.column("q2", { accessor: "q2" }))
  .column("total", {
    formula: ({ refs }) => refs.column("q1"),
    place: { before: "quarters" },
  })
  .column("label", { accessor: "name", place: { after: "extra" } })
  .column("copy", { accessor: "name", place: { after: "account" } })
  .build();

createExcelSchema<Account>({ mode: "excel-table" })
  .column("account", { accessor: "name" })
  .column("q1", { accessor: "q1" })
  .column("total", { formula: ({ refs }) => refs.column("q1"), place: { before: "q1" } })
  .build();

createExcelSchema<Account>()
  .column("account", { accessor: "name" })
  .column("q1", {
    accessor: "q1",
    // @error before: 'q2' is not a column, group or dynamic block declared before this column. Declared: account
    place: { before: "q2" },
  });

createExcelSchema<Account>({ mode: "excel-table" })
  .column("account", { accessor: "name" })
  .column("q1", { accessor: "q1" })
  .column("total", {
    formula: ({ refs }) => refs.column("q1"),
    // @error after: 'acount' is not a column, group or dynamic block declared before this column
    place: { after: "acount" },
  });

createExcelSchema<Account>()
  .column("account", { accessor: "name" })
  .column("q1", {
    accessor: "q1",
    // @error after: Type 'string' is not assignable to type 'undefined'
    place: { before: "account", after: "account" },
  });
