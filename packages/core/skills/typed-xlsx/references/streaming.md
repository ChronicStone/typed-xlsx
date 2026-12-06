# Streaming and large exports

## Contents

- [When to stream](#when-to-stream)
- [The commit loop](#the-commit-loop)
- [Outputs: file, HTTP, S3](#outputs-file-http-s3)
- [Memory options](#memory-options)
- [Splitting across sheets](#splitting-across-sheets)
- [Several sheets from one source](#several-sheets-from-one-source)
- [Enriching each page](#enriching-each-page)
- [Progress](#progress)

## When to stream

`createWorkbook()` holds every row and builds the file at once: simplest, fine for most reports. Use `createWorkbookStream()` when rows come from a cursor or paginated API, when there are more than a few tens of thousands, or when memory is limited (serverless, workers). Schemas, sheets and table options are the same.

## The commit loop

```ts
import { createExcelSchema, createWorkbookStream } from "typed-xlsx";

type Order = { id: string; customer: string; amount: number };

const orders = createExcelSchema<Order>()
  .column("id", { header: "Order", accessor: "id" })
  .column("customer", { header: "Customer", accessor: "customer" })
  .column("amount", {
    header: "Amount",
    accessor: "amount",
    format: "#,##0.00",
    summary: (s) => [s.formula("sum")],
  })
  .build();

export async function exportOrders(pages: AsyncIterable<Order[]>, path: string) {
  // Leaving the scope before an output method starts (a commit threw) removes the temp spool.
  await using workbook = createWorkbookStream({ strings: "inline" });
  const table = await workbook
    .sheet("Orders", { freezePane: { rows: 1 } })
    .table("orders", { schema: orders });
  await table.commitPages(pages);
  await workbook.writeToFile(path);
}
```

- `.table()` is awaited and returns a table handle; `select` and `context` go in its options as usual.
- `commitPages(source)` commits every page of an array, generator, async generator or `ReadableStream`, one at a time, and resolves with `{ pages, rows }`. A source that yields single rows (a database cursor) needs `{ batchSize }`. `{ signal }` stops it and closes the source; pages already committed stay.
- A `commit()` is all or nothing: when a row throws, none of the batch is written, so the batch can be retried. After a failed write to temp storage, the table and the workbook reject every later call.
- Await each `commit()` before the next on the same table. Tables on different sheets can be filled concurrently.
- Commit the pages your source returns; 1,000 to 10,000 rows each is a good range.
- Summary rows, totals rows, charts and pivots are written at the end. `summary.cell()` reducers run across all commits.
- Call exactly one output method. Declare the workbook with `await using` (TypeScript 5.2+ compiled to a `target` below `esnext`, `Symbol.asyncDispose` in `lib`; as plain JavaScript only Node 24+, Bun and Deno parse it): leaving the scope before an output starts removes the temporary spool; once an output has started, it cleans up itself, so `return new Response(workbook.toReadableStream())` inside the scope is safe. Without `await using`, call `await workbook.dispose()` in a `catch` (never in a `finally` around a returned stream).

## Outputs: file, HTTP, S3

| Method                    | Use                                                                                              |
| ------------------------- | ------------------------------------------------------------------------------------------------ |
| `await writeToFile(path)` | a file; missing parent folders are created, written atomically                                   |
| `await pipeToNode(res)`   | Node writable: Express, NestJS `@Res()` or Node `http` responses                                 |
| `toNodeReadable()`        | Node readable: Fastify `reply.send`, AWS SDK `Upload` body                                       |
| `await pipeTo(writable)`  | Web `WritableStream`                                                                             |
| `toReadableStream()`      | Web `ReadableStream`: `new Response(stream)` in Next.js route handlers, Hono, workers, Bun, Deno |

```ts
import { createExcelSchema, createWorkbookStream } from "typed-xlsx";

const rowsSchema = createExcelSchema<{ name: string }>()
  .column("name", { accessor: "name" })
  .build();

export async function handle(pages: AsyncIterable<Array<{ name: string }>>): Promise<Response> {
  const workbook = createWorkbookStream({ tempStorage: "memory" });
  const table = await workbook.sheet("Data").table("rows", { schema: rowsSchema });
  await table.commitPages(pages);

  return new Response(workbook.toReadableStream(), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": 'attachment; filename="export.xlsx"',
    },
  });
}
```

Set response headers before streaming. If the export can fail midway, write to a file first and send it once complete, so the client never receives half a file.

## Memory options

| Option          | Values                                     | Effect                                                                                                                                                                                   |
| --------------- | ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tempStorage`   | `"file"` (default), `"memory"`             | where serialized rows wait; use `"memory"` only without a writable filesystem                                                                                                            |
| `tempDirectory` | path                                       | where the spool goes with `"file"`                                                                                                                                                       |
| `strings`       | `"auto"` (default), `"inline"`, `"shared"` | `"auto"` shares up to 65,536 distinct strings or 4M characters, then writes new text inline; `"inline"` keeps no table; `"shared"` shares everything, memory grows with distinct strings |
| `memoryProfile` | deprecated                                 | use `strings`: `"balanced"` = `"auto"`, `"low-memory"` = `"inline"`, `"compact-file"` = `"shared"`                                                                                       |

Measured (median of 5 runs, Node 26.12, Apple M5): 1M rows × 6 columns with four strings unique to each row peak at 255 MiB with the default `"auto"`, 213 MiB with `"inline"`, 818 MiB with `"shared"`. Sub-row merges, images and `column.rows()` summaries keep metadata for the whole export, so memory grows with them. Hyperlinks are capped: a sheet keeps at most 65,530; later ones become `HYPERLINK()` formulas that keep nothing (see [columns](columns.md#hyperlinks)). Cell notes don't: they go to their own spool. On very wide schemas, set fixed `width`s so widths aren't measured from every cell.

## Splitting across sheets

Excel stops at 1,048,576 rows per sheet, and readers struggle long before. One sheet's XML must also stay under 4 GiB uncompressed (the workbook itself may be larger: it is written as ZIP64). Cap rows per sheet and open a new sheet and table when the cap is reached:

```ts
import { createExcelSchema, createWorkbookStream } from "typed-xlsx";

type Event = { at: Date; user: string; action: string };

const events = createExcelSchema<Event>()
  .column("at", { header: "Time", accessor: "at", format: "yyyy-mm-dd hh:mm" })
  .column("user", { header: "User", accessor: "user" })
  .column("action", { header: "Action", accessor: "action" })
  .build();

export async function exportEvents(pages: AsyncIterable<Event[]>, maxRowsPerSheet = 500_000) {
  const workbook = createWorkbookStream({ strings: "inline" });
  // A function that opens a part gives the handle its exact type.
  const openPart = (part: number) =>
    workbook
      .sheet(part === 1 ? "Events" : `Events ${part}`, { freezePane: { rows: 1 } })
      .table(`events-${part}`, { schema: events });

  let table: Awaited<ReturnType<typeof openPart>> | undefined;
  let part = 0;
  let rowsInSheet = 0;

  for await (const page of pages) {
    let offset = 0;
    while (offset < page.length) {
      if (!table || rowsInSheet === maxRowsPerSheet) {
        part += 1;
        table = await openPart(part);
        rowsInSheet = 0;
      }
      const chunk = page.slice(offset, offset + maxRowsPerSheet - rowsInSheet);
      await table.commit({ rows: chunk });
      offset += chunk.length;
      rowsInSheet += chunk.length;
    }
  }
  if (!table) await openPart(1); // an empty export still gets its headers

  await workbook.writeToFile("./events.xlsx");
}
```

Each part gets its own header and summary rows. Remember that sub-rows multiply worksheet rows: count them when an accessor returns arrays.

## Several sheets from one source

A summary sheet plus one sheet per item (one tab per preset, per customer): read the first pass for the summary while collecting what each detail sheet needs, then query and stream each detail sheet.

```ts nocheck
const items: Array<{ id: string; label: string }> = [];
const summary = await workbook
  .sheet("Summary")
  .table("summary", { schema: summarySchema, context });
for await (const page of summaryPages) {
  items.push(...page.map(({ id, label }) => ({ id, label })));
  await summary.commit({ rows: page });
}
for (const item of items) {
  const detail = await workbook.sheet(item.label.slice(0, 31)).table(`detail-${item.id}`, {
    schema: detailSchema,
    context: { ...context, item },
  });
  for await (const page of detailPages(item.id)) await detail.commit({ rows: page });
}
```

## Enriching each page

The context is fixed when the table is created. When rows need data from another query (metrics, labels, permissions), fetch it per page and merge it into the rows before committing. Keep the schema's row type as the enriched shape.

```ts nocheck
for await (const page of pages) {
  const metrics = await loadMetrics(page.map((row) => row.id));
  await table.commit({
    rows: page.map((row) => ({ ...row, metrics: metrics.get(row.id) ?? null })),
  });
}
```

## Progress

Count rows as you commit and report them (job queue, server-sent events, logs). With a known total, report a percentage.
