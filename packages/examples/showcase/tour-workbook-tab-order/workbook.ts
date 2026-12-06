import { createExcelSchema, createWorkbook } from "typed-xlsx";

const note = createExcelSchema<{ note: string }>()
  .column("note", { header: "Declared", accessor: "note", width: 36 })
  .build();
const declared = (n: number, place?: string) => ({
  schema: note,
  rows: [{ note: `${n} of 4${place ? `, placed ${place}` : ""}` }],
});

/** The Tab order example of the Sheet Options docs: declared order vs tab order. */
export async function buildTabOrder() {
  return createWorkbook()
    .sheet("Data")
    .table("declared", declared(1))
    .sheet("Notes")
    .table("declared", declared(2))
    .sheet("Summary", { place: { before: "Data" } })
    .table("declared", declared(3, 'before "Data"'))
    .sheet("Appendix", { place: { after: "Data" } })
    .table("declared", declared(4, 'after "Data"'))
    .toUint8Array();
  // Tabs: Summary, Data, Appendix, Notes
}

export const buildArtifact = buildTabOrder;
