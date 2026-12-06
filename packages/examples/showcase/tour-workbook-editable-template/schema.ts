// The code of the Editable Workflows recipe (docs/recipes/editable-workflows), before encryption.
import { createExcelSchema, createWorkbook, spreadsheetThemes } from "typed-xlsx";

type StageOption = { stage: string };
type Renewal = {
  account: string;
  currentArr: number;
  proposedArr: number;
  stage: string;
  notes: string;
};

const stagesSchema = createExcelSchema<StageOption>({ mode: "excel-table" })
  .column("stage", { header: "Stage", accessor: "stage" })
  .build();

const renewalSchema = createExcelSchema<Renewal>()
  .theme(spreadsheetThemes.ocean)
  .uses({ stages: stagesSchema })
  .column("account", {
    header: "Account",
    accessor: "account",
    width: 24,
  })
  .column("currentArr", {
    header: "Current ARR",
    accessor: "currentArr",
    format: '"$"#,##0',
  })
  .column("proposedArr", {
    header: "Proposed ARR",
    accessor: "proposedArr",
    format: '"$"#,##0',
    // Unlock only the cells reviewers should edit.
    style: { protection: { locked: false } },
    validation: (v) =>
      v
        .decimal()
        .gte(0)
        .prompt({ title: "Proposed ARR", message: "Enter a non-negative dollar amount." })
        .error({ style: "stop", title: "Invalid amount", message: "ARR cannot be negative." }),
  })
  .column("upliftPct", {
    header: "Uplift",
    // Live formula recalculates immediately as Proposed ARR is edited.
    formula: ({ refs, fx }) =>
      fx.safeDiv(
        refs.column("proposedArr").sub(refs.column("currentArr")),
        refs.column("currentArr"),
      ),
    format: "+0.0%;-0.0%;0.0%",
    // Hide the formula expression in Excel's formula bar while keeping the cell locked.
    style: { protection: { hidden: true } },
    conditionalStyle: (c) =>
      c
        .when(({ refs }) => refs.column("upliftPct").lt(0), {
          fill: { color: "FEE2E2" },
          font: { color: "991B1B", bold: true },
        })
        .when(({ refs }) => refs.column("upliftPct").gte(0.1), {
          fill: { color: "DCFCE7" },
          font: { color: "166534", bold: true },
        }),
  })
  .column("stage", {
    header: "Stage",
    accessor: "stage",
    style: { protection: { locked: false } },
    // Table-backed dropdown with a soft warning so reviewers can still enter an exception.
    validation: (v, { tables }) =>
      v.list(tables.stages.column("stage")).error({
        style: "warning",
        title: "Non-standard stage",
        message: "Select a standard stage or confirm to keep your custom value.",
      }),
  })
  .column("notes", {
    header: "Reviewer notes",
    accessor: "notes",
    width: 36,
    style: { alignment: { wrapText: true }, protection: { locked: false } },
  })
  .build();

export async function buildRenewalTemplate(rows: Renewal[], openPassword: string) {
  const workbook = createWorkbook({
    // Lock tab structure so reviewers cannot rename or delete the hidden Lists tab.
    protection: { password: "structure-lock", structure: true },
  })
    .sheet("Lists", { visibility: "veryHidden" })
    .table("stages", {
      schema: stagesSchema,
      rows: [
        { stage: "Committed" },
        { stage: "Negotiating" },
        { stage: "At Risk" },
        { stage: "Churned" },
      ],
    })
    .sheet("Renewals", {
      place: { before: "Lists" },
      freezePane: { rows: "header", columns: 1 },
      protection: {
        password: "sheet-lock",
        selectLockedCells: true,
        selectUnlockedCells: true,
        autoFilter: true,
        sort: false,
      },
    })
    .table("renewals", {
      title: "Q2 Renewal Review",
      schema: renewalSchema,
      rows,
      autoFilter: true,
      tables: ({ refs }) => ({ stages: refs.sheet("Lists").table("stages") }),
      defaults: {
        cells: {
          unlocked: { preset: "cell.input" },
          locked: { preset: "cell.locked" },
          hidden: { preset: "cell.hidden" },
        },
      },
    });

  // The docs recipe encrypts these bytes with encryptWorkbook(); the preview draws them before that.
  void openPassword;
  return workbook.toUint8Array();
}
