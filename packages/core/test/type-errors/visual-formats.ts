import { createExcelSchema } from "typed-xlsx";

type Row = {
  region: string;
  revenue: number;
  growth: number | null;
  due: Date;
  active: boolean;
  photo?: Uint8Array;
};

// ── Numeric columns take data bars and color scales ─────────────────────────

createExcelSchema<Row>()
  .column("revenue", { accessor: "revenue", dataBar: {} })
  .column("growth", { accessor: "growth", colorScale: { colors: "red-yellow-green", mid: 0 } })
  .column("both", {
    accessor: "revenue",
    dataBar: { color: { rgb: "16A34A" }, min: 0, max: 100, gradient: true, barOnly: true },
    colorScale: { colors: [{ rgb: "FFFFFF" }, { rgb: "63BE7B" }], min: 0 },
  })
  .column("length", { accessor: (row) => row.region.length, dataBar: {} })
  .column("share", {
    formula: ({ refs }) => refs.column("revenue").div(1000),
    colorScale: {},
  })
  .build();

// A transform that returns a number makes the column numeric.
createExcelSchema<Row>()
  .column("regionLength", {
    accessor: "region",
    transform: ({ value }) => value.length,
    dataBar: {},
  })
  .column("dueTime", { accessor: "due", transform: ({ value }) => value.getTime(), colorScale: {} })
  .build();

createExcelSchema<Row>({ mode: "excel-table" }).column("regionLength", {
  accessor: "region",
  transform: ({ value }) => value.length,
  colorScale: {},
});

createExcelSchema<Row>({ mode: "excel-table" }).column("revenue", {
  accessor: "revenue",
  dataBar: { negativeColor: { rgb: "DC2626" } },
});

// ── Other columns are rejected on the key ───────────────────────────────────

createExcelSchema<Row>().column("region", {
  accessor: "region",
  // @error dataBar: 'dataBar' needs a numeric column, and this column's cells hold text
  dataBar: {},
});

// A column with a transform is checked when it is planned, not by its types: a check on the
// transform's return would break its inference. Planning throws for this one.
createExcelSchema<Row>().column("label", {
  accessor: "revenue",
  transform: ({ value }) => value.toFixed(2),
  colorScale: {},
});

createExcelSchema<Row>().column("regionName", {
  accessor: (row) => row.region,
  // @error dataBar: 'dataBar' needs a numeric column, and this column's cells hold text
  dataBar: {},
});

createExcelSchema<Row>().column("due", {
  accessor: "due",
  // @error colorScale: 'colorScale' needs a numeric column, and this column's cells hold dates
  colorScale: {},
});

createExcelSchema<Row>({ mode: "excel-table" }).column("active", {
  accessor: "active",
  // @error dataBar: 'dataBar' needs a numeric column, and this column's cells hold booleans
  dataBar: {},
});

createExcelSchema<Row>().column("photo", {
  type: "image",
  accessor: "photo",
  // @error dataBar: 'dataBar' is not an option of embedded image columns
  dataBar: {},
});

// ── Colors are hex ───────────────────────────────────────────────────────────

createExcelSchema<Row>()
  .column("revenue", {
    accessor: "revenue",
    // @error color: is not a hex color. Use six hex digits
    style: { fill: { color: "green" } },
  })
  .column("growth", {
    accessor: "growth",
    // @error color: is not a hex color
    dataBar: { color: "#16A34" },
  })
  .build();
