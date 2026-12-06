import { describe, expect, it } from "vite-plus/test";
import { createExcelSchema, createWorkbook, createWorkbookStream } from "../src";
import {
  collectFutureFunctionNames,
  collectFutureFunctionNamesFromBytes,
} from "../src/ooxml/future-functions";
import { unzipWorkbookEntries } from "./support/xlsx";
import { streamWorkbookBytes } from "./support/ooxml-order";

// Excel 16 offers to repair a file where an `_xlfn.IFNA` formula reads a cell whose own formula is
// `_xlfn.IFNA`, and strips both, unless workbook.xml declares `_xlfn.IFNA` as a hidden defined name
// the way Excel does when it saves (measured in Excel 16 for Mac, December 2026).

type Policy = { category: string; limit: number; needsReceipt: string };
type Claim = { category: string; amount: number; receipt: string };

const policy = createExcelSchema<Policy>()
  .column("category", { accessor: "category" })
  .column("limit", { accessor: "limit" })
  .column("needsReceipt", { accessor: "needsReceipt" })
  .build();

// The expense-claims shape: the limit is a lookup with a fallback (IFNA), and the status reads
// both another IFNA lookup and the limit cell.
const claims = createExcelSchema<Claim>()
  .uses({ policy })
  .column("category", { accessor: "category" })
  .column("amount", { accessor: "amount" })
  .column("receipt", { accessor: "receipt" })
  .column("limit", {
    formula: ({ refs, tables }) =>
      tables.policy.lookup({
        where: "category",
        is: refs.column("category"),
        take: "limit",
        fallback: 0,
      }),
  })
  .column("status", {
    formula: ({ refs, tables, fx }) =>
      fx.if(
        fx.and(
          tables.policy
            .lookup({
              where: "category",
              is: refs.column("category"),
              take: "needsReceipt",
              fallback: "No",
            })
            .eq("Yes"),
          refs.column("receipt").eq("No"),
        ),
        "Receipt missing",
        fx.if(refs.column("amount").gt(refs.column("limit")), "Over limit", "OK"),
      ),
  })
  .build();

const policyRows: Policy[] = [
  { category: "Travel", limit: 900, needsReceipt: "Yes" },
  { category: "Meals", limit: 45, needsReceipt: "No" },
];
const claimRows: Claim[] = [
  { category: "Travel", amount: 1200, receipt: "Yes" },
  { category: "Meals", amount: 20, receipt: "No" },
  { category: "Gifts", amount: 30, receipt: "No" },
];

function definedNames(bytes: Uint8Array) {
  const workbook = unzipWorkbookEntries(bytes).get("xl/workbook.xml")!;
  return [...workbook.matchAll(/<definedName ([^>]*)>([^<]*)<\/definedName>/g)].map(
    ([, attributes, value]) => ({
      name: /name="([^"]+)"/.exec(attributes!)![1],
      hidden: attributes!.includes('hidden="1"'),
      value,
    }),
  );
}

function buffered() {
  return createWorkbook()
    .sheet("Policy")
    .table("policy", { schema: policy, rows: policyRows })
    .sheet("Claims", { print: { repeatHeaderRows: true } })
    .table("claims", {
      schema: claims,
      rows: claimRows,
      tables: ({ refs }) => ({ policy: refs.sheet("Policy").table("policy") }),
    })
    .toUint8Array();
}

async function streamed() {
  const workbook = createWorkbookStream({ tempStorage: "memory" });
  const policyTable = await workbook.sheet("Policy").table("policy", { schema: policy });
  const claimTable = await workbook
    .sheet("Claims", { print: { repeatHeaderRows: true } })
    .table("claims", { schema: claims, tables: { policy: policyTable } });
  await policyTable.commit({ rows: policyRows });
  await claimTable.commit({ rows: claimRows });
  return streamWorkbookBytes(workbook);
}

describe.each([
  ["buffered", buffered],
  ["stream", streamed],
] as const)("newer functions are declared in workbook.xml (%s)", (_, build) => {
  it("declares _xlfn.IFNA once, hidden, as #NAME?, before the other names", async () => {
    const bytes = await build();
    const sheets = [...unzipWorkbookEntries(bytes).entries()]
      .filter(([path]) => path.startsWith("xl/worksheets/sheet"))
      .map(([, xml]) => xml)
      .join("");
    expect(sheets).toContain("_xlfn.IFNA(");
    const names = definedNames(bytes);
    expect(names.filter((name) => name.name === "_xlfn.IFNA")).toEqual([
      { name: "_xlfn.IFNA", hidden: true, value: "#NAME?" },
    ]);
    expect(names[0]!.name).toBe("_xlfn.IFNA");
    expect(names.some((name) => name.name === "_xlnm.Print_Titles")).toBe(true);
  });
});

describe("a workbook without newer functions", () => {
  it("declares no _xlfn name", async () => {
    const schema = createExcelSchema<{ a: number }>()
      .column("a", { accessor: "a" })
      .column("b", { formula: ({ refs, fx }) => fx.ifError(refs.column("a").div(2), 0) })
      .build();
    const bytes = await createWorkbook()
      .sheet("S")
      .table("t", { schema, rows: [{ a: 1 }] })
      .toUint8Array();
    expect(unzipWorkbookEntries(bytes).get("xl/workbook.xml")).not.toContain("_xlfn");
  });
});

describe("collecting _xlfn names", () => {
  const xml =
    '<c r="A1"><f>_xlfn.IFNA(_xlfn._xlws.SORT(B1:B3),0)+_xlfn.STDEV.S(C1:C3)</f></c>' +
    '<c r="A2" t="str"><f>"_xlfn.NOTACALL"</f><v>_xlfn.IFNA</v></c>' +
    '<c r="A3" t="inlineStr"><is><t>_xlfn..( _xlfn.9BAD( _xlfn.lower(</t></is></c>';
  const expected = ["_xlfn.IFNA", "_xlfn.STDEV.S", "_xlfn._xlws.SORT"];

  it("reads the called names from text, not names in strings, values or invalid names", () => {
    const names = new Set<string>();
    collectFutureFunctionNames(xml, names);
    expect([...names].sort()).toEqual(expected);
  });

  it("reads the same names from the encoded bytes", () => {
    const names = new Set<string>();
    collectFutureFunctionNamesFromBytes(new TextEncoder().encode(xml), names);
    expect([...names].sort()).toEqual(expected);
  });
});
