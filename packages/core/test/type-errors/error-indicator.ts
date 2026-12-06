import { createExcelSchema } from "typed-xlsx";

type Row = { postcode: string; done: boolean };

// ── errorIndicator on columns that write text ───────────────────────────────

createExcelSchema<Row>()
  .column("postcode", { accessor: "postcode", errorIndicator: true })
  .column("badge", {
    type: "badge",
    accessor: "postcode",
    defaultVariant: {},
    errorIndicator: true,
  })
  .build();

createExcelSchema<Row>({ mode: "excel-table" })
  .column("postcode", { accessor: "postcode", errorIndicator: false })
  .build();

createExcelSchema<Row>()
  .column("postcode", { accessor: "postcode" })
  .column("copy", {
    formula: () => "fixed",
    // @error errorIndicator: 'errorIndicator' is not an option of formula columns
    errorIndicator: true,
  });

createExcelSchema<Row>().column("done", {
  type: "checkbox",
  accessor: "done",
  // @error errorIndicator: 'errorIndicator' is not an option of checkbox columns
  errorIndicator: true,
});
