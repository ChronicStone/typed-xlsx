import { createExcelSchema, createWorkbook } from "typed-xlsx";

/**
 * The 5.4 changelog's data bars and color scales example: Excel's own conditional formats on two
 * number columns, so they update when someone edits a cell.
 */
type Product = { product: string; sold: number; margin: number };

const schema = createExcelSchema<Product>()
  .column("product", { header: "Product", accessor: "product", width: 18 })
  .column("sold", { header: "Sold", accessor: "sold", width: 16, dataBar: {} })
  .column("margin", {
    header: "Margin",
    accessor: "margin",
    width: 12,
    format: "0%",
    colorScale: { colors: "red-yellow-green" },
  })
  .build();

const rows: Product[] = [
  { product: "Keyboard", sold: 1840, margin: 0.38 },
  { product: "Monitor", sold: 920, margin: 0.21 },
  { product: "Dock", sold: 310, margin: 0.06 },
  { product: "Mouse", sold: 2210, margin: 0.44 },
  { product: "Webcam", sold: 640, margin: 0.15 },
  { product: "Headset", sold: 1180, margin: 0.29 },
];

export function buildArtifact() {
  return createWorkbook().sheet("Products").table("products", { schema, rows }).toUint8Array();
}
