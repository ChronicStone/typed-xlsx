import { createExcelSchema, createWorkbook, headerFooter } from "typed-xlsx";

type Invoice = { id: string; customer: string; amount: number };

const schema = createExcelSchema<Invoice>()
  .column("id", { header: "Invoice", accessor: "id" })
  .column("customer", { header: "Customer", accessor: "customer" })
  .column("amount", { header: "Amount", accessor: "amount" })
  .build();

const CUSTOMERS = ["Acme Corp", "Globex Inc", "Initech", "Umbrella", "Hooli", "Stark Industries"];
const invoices = (prefix: string, count: number, start = 0): Invoice[] =>
  Array.from({ length: count }, (_, i) => ({
    id: `${prefix}-${String(start + i + 1).padStart(4, "0")}`,
    customer: CUSTOMERS[(start + i) % CUSTOMERS.length]!,
    amount: 800 + (((start + i) * 337) % 9100),
  }));

/** The two examples of the Printing docs, with enough rows to fill more than one page. */
export async function buildPrintingTour() {
  return (
    createWorkbook()
      .sheet("Invoices", {
        print: {
          orientation: "landscape",
          paperSize: "A4",
          fitTo: "width",
          margins: { top: 1, bottom: 1 },
          header: { center: "Q1 invoices" },
          footer: {
            left: [headerFooter.sheetName],
            right: ["Page ", headerFooter.pageNumber, " of ", headerFooter.pageCount],
          },
          repeatHeaderRows: true,
        },
      })
      .table("invoices", { title: "Q1 invoices", schema, rows: invoices("INV", 60) })
      // Print area and page breaks
      .sheet("Print area", {
        print: { area: ["open", "paid"], pageBreaks: { after: ["open"] } },
      })
      .table("open", { title: "Open invoices", schema, rows: invoices("OPEN", 6) })
      .table("paid", { title: "Paid invoices", schema, rows: invoices("PAID", 6, 6) })
      .table("notes", { title: "Internal notes", schema, rows: invoices("NOTE", 3, 12) })
      .toUint8Array()
  );
}

export const buildArtifact = buildPrintingTour;
