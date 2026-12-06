import { createExcelSchema } from "typed-xlsx";

type Order = { id: string; status: "open" | "overdue"; amount: number };

// ── Whole-row styles ────────────────────────────────────────────────────────

createExcelSchema<Order>()
  .column("status", { accessor: "status" })
  .column("amount", { accessor: "amount" })
  .group("totals", (group) => group.column("net", { accessor: "amount" }))
  .rows({
    style: ({ row, rowIndex, subRowIndex, ctx }) =>
      row.status === "overdue" && rowIndex + subRowIndex >= 0 && ctx === undefined
        ? { fill: { color: "FEF2F2" } }
        : undefined,
    conditionalStyle: (c) =>
      c
        .when(({ refs }) => refs.column("status").eq("overdue"), { font: { bold: true } })
        .when(({ refs, fx }) => fx.sum(refs.group("totals")).gt(100), { font: { italic: true } }),
  })
  .build();

createExcelSchema<Order>({ mode: "excel-table" })
  .column("amount", { accessor: "amount" })
  .rows({ style: { font: { bold: true } } })
  .build();

createExcelSchema<Order>()
  .column("status", { accessor: "status" })
  .rows({
    conditionalStyle: (c) =>
      // @error "amount": Argument of type '"amount"' is not assignable to parameter of type '"status"'
      c.when(({ refs }) => refs.column("amount").gt(0), { font: { bold: true } }),
  });

createExcelSchema<Order>()
  .column("status", { accessor: "status" })
  .rows({
    // @error style: is not assignable to type 'CellStyle | undefined'
    style: ({ row }) => row.status,
  });
