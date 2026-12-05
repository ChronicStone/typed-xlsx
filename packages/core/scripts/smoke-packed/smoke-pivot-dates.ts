// Pivot date fields against the packed declarations, checked with several TypeScript versions:
// TypeScript before 6 infers `{ field, by }` differently from 6 and later.
import { createExcelSchema, createWorkbook } from "typed-xlsx";

type Order = { orderedAt: Date; region: string; revenue: number };

const orders = createExcelSchema<Order>()
  .column("orderedAt", { accessor: "orderedAt" })
  .column("region", { accessor: "region" })
  .column("revenue", { accessor: "revenue" })
  .build();

createWorkbook()
  .sheet("Orders")
  .table("orders", { schema: orders, rows: [] })
  .sheet("Pivots")
  .pivot("byQuarter", ({ refs }) =>
    refs
      .sheet("Orders")
      .table("orders")
      .pivot({
        rows: [{ field: "orderedAt", by: ["year", "quarter"] }],
        columns: ["region"],
        values: { revenue: "sum" },
      }),
  )
  .pivot("byYear", ({ refs }) =>
    refs
      .sheet("Orders")
      .table("orders")
      .pivot({
        rows: ["region"],
        columns: [{ field: "orderedAt", by: "year" }],
        values: { revenue: "sum" },
      }),
  )
  .pivot("notADate", ({ refs }) =>
    refs
      .sheet("Orders")
      .table("orders")
      .pivot({
        // @ts-expect-error region is not a date column
        rows: [{ field: "region", by: "year" }],
        values: { revenue: "sum" },
      }),
  );
