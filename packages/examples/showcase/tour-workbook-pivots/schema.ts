import { createExcelSchema } from "typed-xlsx";
import type { DatedSale, ProductSale, Sale } from "./data";

export const salesSchema = createExcelSchema<Sale>()
  .column("region", { header: "Region", accessor: "region" })
  .column("month", { header: "Month", accessor: "month" })
  .column("channel", { header: "Channel", accessor: "channel" })
  .column("revenue", { header: "Revenue", accessor: "revenue", style: { numFmt: "#,##0" } })
  .build();

export const productSalesSchema = createExcelSchema<ProductSale>()
  .column("region", { header: "Region", accessor: "region" })
  .column("product", { header: "Product", accessor: "product" })
  .column("revenue", { header: "Revenue", accessor: "revenue", style: { numFmt: "#,##0" } })
  .column("orders", { header: "Orders", accessor: "orders" })
  .build();

export const datedSalesSchema = createExcelSchema<DatedSale>()
  .column("orderedAt", {
    header: "Ordered",
    accessor: "orderedAt",
    style: { numFmt: "yyyy-mm-dd" },
  })
  .column("region", { header: "Region", accessor: "region" })
  .column("revenue", { header: "Revenue", accessor: "revenue", style: { numFmt: "#,##0" } })
  .build();
