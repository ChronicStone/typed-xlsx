import { createWorkbookStream, spreadsheetThemes } from "typed-xlsx";
import { encryptWorkbook } from "typed-xlsx/encrypt";
import { NOVEMBER_2026, PASSWORD, PAY_DATE, payrollPages } from "./data";
import { payrollSchema } from "./schema";

/**
 * Streams the payroll from the HR system page by page, then encrypts the finished file: Excel
 * asks for the password before it shows anything.
 */
async function streamPayroll() {
  const workbook = createWorkbookStream();
  const sheet = workbook.sheet("Payroll November 2026", {
    freezePane: { rows: "header", columns: 3 },
    print: { orientation: "landscape", fitTo: "width", repeatHeaderRows: true },
  });
  const payroll = await sheet.table("payroll", {
    schema: payrollSchema,
    context: NOVEMBER_2026,
    theme: spreadsheetThemes.ocean,
    // Rows arrive ordered by department, so each group is written as soon as it closes.
    groupBy: [
      { column: "department", label: ({ key }) => `${key ?? "No department"}`, subtotals: true },
    ],
  });

  // Declared before the first commit, so its formulas and reducers see every row.
  sheet.block("head", {
    place: { above: "payroll" },
    title: "Payroll register, November 2026",
    subtitle: "Confidential: salaries and bank details. This file opens with a password.",
    fields: [
      { label: "Pay date", value: PAY_DATE, format: "dd mmm yyyy" },
      { label: "Employer", value: "Lumen SAS, SIRET 912 334 556 00027" },
    ],
    kpis: [
      { label: "Gross pay", value: payroll.column("gross").sum(), format: "#,##0" },
      { label: "Net pay", value: payroll.column("net").sum(), format: "#,##0" },
      { label: "Employer cost", value: payroll.column("employerCost").sum(), format: "#,##0" },
      {
        label: "Headcount (FTE)",
        value: payroll.reduce({ init: () => 0, step: (fte, row) => fte + row.fte }),
        format: "0.0",
      },
      {
        label: "With overtime",
        value: payroll.reduce({
          init: () => 0,
          step: (n, row) => n + (row.overtimeHours > 0 ? 1 : 0),
        }),
        format: "#,##0",
      },
    ],
  });

  for (const page of payrollPages()) {
    await payroll.commit({ rows: page });
  }
  return workbook;
}

/** The file to download. encryptWorkbook() reads the whole stream into memory, then encrypts it. */
export async function buildPayrollRegister() {
  const workbook = await streamPayroll();
  return encryptWorkbook(workbook.toReadableStream(), { password: PASSWORD });
}

/** The same workbook before encryption, which the playground draws. */
export async function buildPreviewArtifact() {
  const workbook = await streamPayroll();
  return new Uint8Array(await new Response(workbook.toReadableStream()).arrayBuffer());
}

export const buildArtifact = buildPayrollRegister;
