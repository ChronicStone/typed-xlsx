import { createExcelSchema } from "typed-xlsx";

type Row = { region: string; growth: number; score: number | null };

// ── Icon sets on numeric columns ────────────────────────────────────────────

createExcelSchema<Row>()
  .column("growth", { accessor: "growth", iconSet: { icons: "3-arrows", steps: [0, 0.1] } })
  .column("score", { accessor: "score", iconSet: { icons: "5-ratings", iconOnly: true } })
  .column("pct", {
    accessor: "growth",
    iconSet: { icons: "4-traffic-lights", steps: [10, 50, 90], unit: "percentile", reverse: true },
  })
  .column("double", {
    formula: ({ refs }) => refs.column("growth").mul(2),
    iconSet: { icons: "3-stars" },
  })
  .build();

createExcelSchema<Row>({ mode: "excel-table" })
  .column("growth", { accessor: "growth", iconSet: { icons: "5-boxes" } })
  .build();

createExcelSchema<Row>().column("growth", {
  accessor: "growth",
  // @error icons: '3-arrows' has 3 icons, so steps takes 2 values (where each icon after the first starts), not 3
  iconSet: { icons: "3-arrows", steps: [0, 0.1, 0.2] },
});

createExcelSchema<Row>().column("growth", {
  accessor: "growth",
  // @error icons: '5-quarters' has 5 icons, so steps takes 4 values
  iconSet: { icons: "5-quarters", steps: [1, 2] },
});

createExcelSchema<Row>().column("region", {
  accessor: "region",
  // @error iconSet: 'iconSet' needs a numeric column, and this column's cells hold text
  iconSet: { icons: "3-flags" },
});

createExcelSchema<Row>().column("growth", {
  accessor: "growth",
  // @error icons: '3-arrow' is not an Excel icon set. Sets:
  iconSet: { icons: "3-arrow" },
});

createExcelSchema<Row>().column("growth", {
  accessor: "growth",
  // @error unit: reads steps as cell values
  iconSet: { icons: "3-arrows", unit: "number" },
});
