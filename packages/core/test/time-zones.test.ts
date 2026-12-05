import { afterEach, describe, expect, it } from "vite-plus/test";
import {
  createExcelSchema,
  createWorkbook,
  createWorkbookStream,
  type WorkbookOptions,
} from "../src";
import { MemoryWorkbookSink } from "./helpers";
import { unzipWorkbookEntries } from "./support/xlsx";

type Event = { at: Date | Date[] };

const schema = createExcelSchema<Event>()
  .column("at", { accessor: "at", format: "yyyy-mm-dd hh:mm" })
  .build();

function bufferedSheet(rows: Event[], options?: WorkbookOptions, table: any = schema) {
  const bytes = createWorkbook(options)
    .sheet("S")
    .table("t", { schema: table, rows })
    .toUint8ArraySync();
  return unzipWorkbookEntries(bytes).get("xl/worksheets/sheet1.xml")!;
}

async function streamSheet(rows: Event[], options?: WorkbookOptions, table: any = schema) {
  const workbook = createWorkbookStream({ tempStorage: "memory", ...options });
  const handle = await workbook.sheet("S").table("t", { schema: table });
  await handle.commit({ rows });
  const sink = new MemoryWorkbookSink();
  await workbook.pipeTo(
    new WritableStream({ write: (chunk) => sink.write(chunk), close: () => sink.close() }),
  );
  return unzipWorkbookEntries(sink.toUint8Array()).get("xl/worksheets/sheet1.xml")!;
}

/** Serial numbers of column A's body cells. */
function serials(sheetXml: string) {
  return [...sheetXml.matchAll(/<c r="A(\d+)"[^>]*><v>([^<]+)<\/v><\/c>/g)]
    .filter((match) => Number(match[1]) > 1)
    .map((match) => Number(match[2]));
}

// Serial of a wall-clock date and time, computed independently of the library.
function serialOf(year: number, month: number, day: number, hour = 0, minute = 0) {
  return (Date.UTC(year, month - 1, day, hour, minute) - Date.UTC(1899, 11, 30)) / 86_400_000;
}

const originalTz = process.env.TZ;
afterEach(() => {
  if (originalTz === undefined) delete process.env.TZ;
  else process.env.TZ = originalTz;
});

// 2026-03-14 00:00 in Paris (UTC+1), what `new Date(2026, 2, 14)` gives there.
const parisMidnight = new Date(Date.UTC(2026, 2, 13, 23, 0));

describe("timeZone", () => {
  it("writes UTC parts by default, byte for byte as before", () => {
    expect(serials(bufferedSheet([{ at: parisMidnight }]))).toEqual([serialOf(2026, 3, 13, 23)]);
    expect(bufferedSheet([{ at: parisMidnight }], { timeZone: "utc" })).toBe(
      bufferedSheet([{ at: parisMidnight }]),
    );
  });

  it('writes local midnight as midnight with timeZone: "local"', () => {
    process.env.TZ = "Europe/Paris";
    const localMidnight = new Date(2026, 2, 14);
    expect(localMidnight.getTime()).toBe(parisMidnight.getTime());
    expect(serials(bufferedSheet([{ at: localMidnight }], { timeZone: "local" }))).toEqual([46095]);
  });

  it("writes the wall clock of an IANA zone", () => {
    expect(serials(bufferedSheet([{ at: parisMidnight }], { timeZone: "Europe/Paris" }))).toEqual([
      46095,
    ]);
  });

  it("follows both DST switches", () => {
    const rows = [
      // 2026-03-29: 01:59 CET, then 03:00 CEST.
      { at: new Date(Date.UTC(2026, 2, 29, 0, 59)) },
      { at: new Date(Date.UTC(2026, 2, 29, 1, 0)) },
      // 2026-10-25: 02:30 CEST, then 02:30 CET an hour later.
      { at: new Date(Date.UTC(2026, 9, 25, 0, 30)) },
      { at: new Date(Date.UTC(2026, 9, 25, 1, 30)) },
      { at: new Date(Date.UTC(2026, 9, 25, 23, 0)) },
    ];
    expect(serials(bufferedSheet(rows, { timeZone: "Europe/Paris" }))).toEqual([
      serialOf(2026, 3, 29, 1, 59),
      serialOf(2026, 3, 29, 3, 0),
      serialOf(2026, 10, 25, 2, 30),
      serialOf(2026, 10, 25, 2, 30),
      serialOf(2026, 10, 26, 0, 0),
    ]);
  });

  it("handles 45- and 30-minute offsets", () => {
    const instant = new Date(Date.UTC(2026, 0, 15, 12, 0));
    expect(serials(bufferedSheet([{ at: instant }], { timeZone: "Asia/Kathmandu" }))).toEqual([
      serialOf(2026, 1, 15, 17, 45),
    ]);
    expect(serials(bufferedSheet([{ at: instant }], { timeZone: "Australia/Adelaide" }))).toEqual([
      serialOf(2026, 1, 15, 22, 30),
    ]);
  });

  it("checks Excel's date range after the shift", () => {
    // 31 Dec 1899 16:00 UTC is 1 Jan 1900 01:00 in Tokyo: valid there, out of range in UTC.
    const early = new Date(Date.UTC(1899, 11, 31, 16, 0));
    expect(() => bufferedSheet([{ at: early }])).toThrow(/A2/);
    const [serial] = serials(bufferedSheet([{ at: early }], { timeZone: "Asia/Tokyo" }));
    expect(serial).toBeCloseTo(1 + 1 / 24, 10);

    const late = new Date(Date.UTC(9999, 11, 31, 20, 0));
    expect(() => bufferedSheet([{ at: late }], { timeZone: "Pacific/Kiritimati" })).toThrow(/A2/);
  });

  it("applies Excel's fake 1900 leap day to the shifted date", () => {
    // 28 Feb 1900 23:00 UTC is 1 Mar 1900 08:00 in Tokyo, serial 61 and a third.
    const instant = new Date(Date.UTC(1900, 1, 28, 23, 0));
    const [serial] = serials(bufferedSheet([{ at: instant }], { timeZone: "Asia/Tokyo" }));
    expect(serial).toBeCloseTo(61 + 8 / 24, 10);
  });

  it("explains an unknown zone name when the workbook is created", () => {
    expect(() => createWorkbook({ timeZone: "Europe/Pariss" })).toThrow(
      'Unknown time zone "Europe/Pariss". Use "utc", "local", or an IANA name such as "Europe/Paris".',
    );
    expect(() => createWorkbookStream({ timeZone: "Europe/Pariss" })).toThrow(
      'Unknown time zone "Europe/Pariss"',
    );
  });

  it("lets a column override the workbook's zone", () => {
    const mixed = createExcelSchema<{ at: Date }>()
      .column("paris", { accessor: "at" })
      .column("utc", { accessor: "at", timeZone: "utc" })
      .column("newYork", { accessor: "at", timeZone: "America/New_York" })
      .build();
    const xml = createWorkbook({ timeZone: "Europe/Paris" })
      .sheet("S")
      .table("t", { schema: mixed, rows: [{ at: parisMidnight }] })
      .toUint8ArraySync();
    const sheet = unzipWorkbookEntries(xml).get("xl/worksheets/sheet1.xml")!;
    const values = [...sheet.matchAll(/<c r="[A-C]2"[^>]*><v>([^<]+)<\/v>/g)].map((m) =>
      Number(m[1]),
    );
    expect(values).toEqual([46095, serialOf(2026, 3, 13, 23), serialOf(2026, 3, 13, 19)]);
  });

  it("shifts every Date of an array value", () => {
    const rows = [{ at: [parisMidnight, new Date(Date.UTC(2026, 6, 1, 22, 0))] }];
    expect(serials(bufferedSheet(rows, { timeZone: "Europe/Paris" }))).toEqual([
      46095,
      serialOf(2026, 7, 2),
    ]);
  });

  it("writes the same sheet from the stream builder", async () => {
    const rows = [{ at: parisMidnight }, { at: new Date(Date.UTC(2026, 9, 25, 1, 30)) }];
    for (const options of [undefined, { timeZone: "Europe/Paris" }, { timeZone: "local" }]) {
      process.env.TZ = "America/New_York";
      expect(serials(await streamSheet(rows, options))).toEqual(
        serials(bufferedSheet(rows, options)),
      );
    }
  });

  it("computes stored formula values from the shifted Date, as Excel would", async () => {
    // 2026-03-31 23:30 UTC is 2026-04-01 01:30 in Paris (CEST): the month changes with the zone.
    const lateMarch = new Date(Date.UTC(2026, 2, 31, 23, 30));
    const withFormulas = createExcelSchema<{ at: Date }>()
      .column("at", {
        accessor: "at",
        format: "yyyy-mm-dd hh:mm",
        summary: (s) => [s.formula("max")],
      })
      .column("monthEnd", { formula: ({ refs, fx }) => fx.eoMonth(refs.column("at"), 0) })
      .column("nextDay", { formula: ({ refs }) => refs.column("at").add(1) })
      .build();
    const stored = (xml: string) =>
      Object.fromEntries(
        [...xml.matchAll(/<c r="([A-Z]+\d+)"[^>]*><f>[^<]*<\/f><v>([^<]*)<\/v><\/c>/g)].map(
          ([, ref, value]) => [ref, Number(value)],
        ),
      );
    const options = { timeZone: "Europe/Paris" } as const;
    const buffered = bufferedSheet([{ at: lateMarch }], options, withFormulas);
    const streamed = await streamSheet([{ at: lateMarch }], options, withFormulas);
    const wallClock = serialOf(2026, 4, 1, 1, 30);
    for (const xml of [buffered, streamed]) {
      expect(serials(xml)[0]).toBeCloseTo(wallClock, 9);
      const values = stored(xml);
      expect(values.B2).toBe(serialOf(2026, 4, 30));
      expect(values.C2).toBeCloseTo(wallClock + 1, 9);
      expect(values.A3).toBeCloseTo(wallClock, 9);
    }
  });

  it("shifts a summary cell's Date result", () => {
    const withLatest = createExcelSchema<{ at: Date }>()
      .column("at", {
        accessor: "at",
        summary: (s) => [
          s.cell({
            init: () => 0,
            step: (latest: number, row) => Math.max(latest, row.at.getTime()),
            finalize: (latest) => new Date(latest),
          }),
        ],
      })
      .build();
    const sheet = bufferedSheet([{ at: parisMidnight }], { timeZone: "Europe/Paris" }, withLatest);
    expect([...sheet.matchAll(/<c r="A3"[^>]*><v>([^<]+)<\/v>/g)].map((m) => Number(m[1]))).toEqual(
      [46095],
    );
  });

  it("shifts validation date bounds", () => {
    const bounded = createExcelSchema<{ at: Date }>()
      .column("at", {
        accessor: "at",
        validation: (v) => v.date().between(parisMidnight, new Date(Date.UTC(2026, 11, 30, 23, 0))),
      })
      .build();
    const sheet = bufferedSheet([{ at: parisMidnight }], { timeZone: "Europe/Paris" }, bounded);
    expect(sheet).toContain(
      `<formula1>46095</formula1><formula2>${serialOf(2026, 12, 31)}</formula2>`,
    );
  });

  it("measures the width of a local-midnight date without a time part", () => {
    const dateOnly = createExcelSchema<{ at: Date }>().column("at", { accessor: "at" }).build();
    const width = (options?: WorkbookOptions) =>
      Number(
        /<col [^>]*width="([\d.]+)"/.exec(
          bufferedSheet([{ at: parisMidnight }], options, dateOnly),
        )?.[1],
      );
    expect(width({ timeZone: "Europe/Paris" })).toBeLessThan(width());
  });

  it("groups a pivot by the shifted month", () => {
    const sales = createExcelSchema<{ at: Date; amount: number }>()
      .column("at", { header: "Ordered", accessor: "at" })
      .column("amount", { accessor: "amount" })
      .build();
    // 31 Mar 2026 22:30 UTC is 1 Apr 00:30 in Paris.
    const rows = [
      { at: new Date(Date.UTC(2026, 2, 31, 22, 30)), amount: 5 },
      { at: new Date(Date.UTC(2026, 2, 10, 12, 0)), amount: 7 },
    ];
    const pivotSheet = (options?: WorkbookOptions) => {
      const bytes = createWorkbook(options)
        .sheet("Sales")
        .table("sales", { schema: sales, rows })
        .sheet("Analysis")
        .pivot("byMonth", ({ refs }) =>
          refs
            .sheet("Sales")
            .table("sales")
            .pivot({
              rows: [{ field: "at", by: "month" }],
              values: { amount: "sum" },
            }),
        )
        .toUint8ArraySync();
      const entries = unzipWorkbookEntries(bytes);
      return {
        cache: [...entries].find(([name]) => /pivotCacheDefinition/.test(name))![1],
        amounts: [...entries.get("xl/worksheets/sheet2.xml")!.matchAll(/<v>(\d+)<\/v>/g)].map(
          (match) => Number(match[1]),
        ),
      };
    };
    const paris = pivotSheet({ timeZone: "Europe/Paris" });
    expect(paris.cache).toContain('maxDate="2026-04-01T00:30:00"');
    // March and April each get a row, then the grand total.
    expect(paris.amounts.slice(-3)).toEqual([7, 5, 12]);
    // In UTC both orders fall in March.
    expect(pivotSheet().amounts.slice(-2)).toEqual([12, 12]);
  });
});
