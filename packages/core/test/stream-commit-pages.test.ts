import { describe, expect, it } from "vite-plus/test";
import { createExcelSchema, createWorkbookStream } from "../src";
import { MemoryWorkbookSink } from "./helpers";
import { unzipWorkbookEntries } from "./support/xlsx";

type Row = { id: number; when?: Date };

const schema = createExcelSchema<Row>()
  .column("id", { accessor: "id" })
  .column("when", { accessor: (row) => row.when ?? null })
  .build();

const page = (from: number, count: number): Row[] =>
  Array.from({ length: count }, (_, index) => ({ id: from + index }));

async function openTable() {
  const workbook = createWorkbookStream({ tempStorage: "memory" });
  const table = await workbook.sheet("Rows").table("rows", { schema });
  const ids = async () => {
    const sink = new MemoryWorkbookSink();
    await workbook.pipeTo(
      new WritableStream({ write: (chunk) => sink.write(chunk), close: () => sink.close() }),
    );
    const xml = unzipWorkbookEntries(sink.toUint8Array()).get("xl/worksheets/sheet1.xml")!;
    return [...xml.matchAll(/<c r="A\d+"[^>]*><v>(\d+)<\/v>/g)].map((match) => Number(match[1]));
  };
  return { table, ids };
}

describe("commitPages", () => {
  it("commits pages from an array, a sync generator and an async generator", async () => {
    const { table, ids } = await openTable();
    function* syncPages() {
      yield page(4, 2);
    }
    async function* asyncPages() {
      yield page(6, 1);
      yield [];
      yield page(7, 2);
    }

    expect(await table.commitPages([page(1, 3)])).toEqual({ pages: 1, rows: 3 });
    expect(await table.commitPages(syncPages())).toEqual({ pages: 1, rows: 2 });
    expect(await table.commitPages(asyncPages())).toEqual({ pages: 2, rows: 3 });
    expect(await ids()).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it("commits a ReadableStream of pages", async () => {
    const { table, ids } = await openTable();
    const stream = new ReadableStream<Row[]>({
      start(controller) {
        controller.enqueue(page(1, 2));
        controller.enqueue(page(3, 1));
        controller.close();
      },
    });

    expect(await table.commitPages(stream)).toEqual({ pages: 2, rows: 3 });
    expect(await ids()).toEqual([1, 2, 3]);
  });

  it("reads a ReadableStream without Symbol.asyncIterator (Safari) and releases its lock", async () => {
    const { table, ids } = await openTable();
    const withoutAsyncIterator = <T>(stream: ReadableStream<T>) => {
      Object.defineProperty(stream, Symbol.asyncIterator, { value: undefined });
      return stream;
    };
    const pages = withoutAsyncIterator(
      new ReadableStream<Row[]>({
        start(controller) {
          controller.enqueue(page(1, 2));
          controller.enqueue(page(3, 1));
          controller.close();
        },
      }),
    );
    expect(await table.commitPages(pages)).toEqual({ pages: 2, rows: 3 });
    expect(pages.locked).toBe(false);

    const rows = withoutAsyncIterator(
      new ReadableStream<Row>({
        start(controller) {
          for (let id = 4; id <= 6; id += 1) controller.enqueue({ id });
          controller.close();
        },
      }),
    );
    expect(await table.commitPages(rows, { batchSize: 2 })).toEqual({ pages: 2, rows: 3 });
    expect(rows.locked).toBe(false);
    expect(await ids()).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it("cancels a ReadableStream without Symbol.asyncIterator on abort and on error", async () => {
    const { table } = await openTable();
    const controller = new AbortController();
    const cancelled: unknown[] = [];
    let pulls = 0;
    const aborting = new ReadableStream<Row[]>({
      pull(stream) {
        pulls += 1;
        stream.enqueue(page(pulls, 1));
        if (pulls === 2) controller.abort(new Error("client went away"));
      },
      cancel: (reason) => void cancelled.push(reason),
    });
    Object.defineProperty(aborting, Symbol.asyncIterator, { value: undefined });
    await expect(table.commitPages(aborting, { signal: controller.signal })).rejects.toThrow(
      "client went away",
    );
    expect(aborting.locked).toBe(false);
    expect(cancelled).toHaveLength(1);

    const failing = new ReadableStream<Row[]>({
      start(stream) {
        stream.enqueue([{ id: 1, when: new Date(Number.NaN) }]);
      },
      cancel: (reason) => void cancelled.push(reason),
    });
    Object.defineProperty(failing, Symbol.asyncIterator, { value: undefined });
    await expect(table.commitPages(failing)).rejects.toThrow(/invalid Date/);
    expect(failing.locked).toBe(false);
    expect(cancelled).toHaveLength(2);

    const waiting = new ReadableStream<Row[]>({ cancel: (reason) => void cancelled.push(reason) });
    Object.defineProperty(waiting, Symbol.asyncIterator, { value: undefined });
    const stopper = new AbortController();
    const result = table.commitPages(waiting, { signal: stopper.signal });
    stopper.abort();
    await expect(result).rejects.toMatchObject({ name: "AbortError" });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(waiting.locked).toBe(false);
    expect(cancelled).toHaveLength(3);
  });

  it("groups a cursor of single rows into pages of batchSize", async () => {
    const { table, ids } = await openTable();
    const committed: number[] = [];
    async function* cursor() {
      for (let id = 1; id <= 7; id += 1) yield { id };
    }
    const original = table.commit.bind(table);
    table.commit = async (batch) => {
      committed.push(batch.rows.length);
      await original(batch);
    };

    expect(await table.commitPages(cursor(), { batchSize: 3 })).toEqual({ pages: 3, rows: 7 });
    expect(committed).toEqual([3, 3, 1]);
    expect(await ids()).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it("does not pull the next page before the previous commit resolves", async () => {
    const { table } = await openTable();
    const events: string[] = [];
    async function* pages() {
      for (let index = 0; index < 3; index += 1) {
        events.push(`pull ${index}`);
        yield page(index * 10, 2);
      }
    }
    const original = table.commit.bind(table);
    table.commit = async (batch) => {
      events.push(`commit ${batch.rows[0]!.id}`);
      await new Promise((resolve) => setTimeout(resolve, 5));
      await original(batch);
      events.push(`done ${batch.rows[0]!.id}`);
    };

    await table.commitPages(pages());
    expect(events).toEqual([
      "pull 0",
      "commit 0",
      "done 0",
      "pull 1",
      "commit 10",
      "done 10",
      "pull 2",
      "commit 20",
      "done 20",
    ]);
  });

  it("closes the source and keeps earlier pages when a page fails, which can then be retried", async () => {
    const { table, ids } = await openTable();
    let closed = false;
    async function* pages() {
      try {
        yield page(1, 2);
        yield [{ id: 3 }, { id: 4, when: new Date(Number.NaN) }];
        yield page(5, 1);
      } finally {
        closed = true;
      }
    }

    await expect(table.commitPages(pages())).rejects.toThrow(/invalid Date/);
    expect(closed).toBe(true);
    await table.commitPages([page(3, 3)]);
    expect(await ids()).toEqual([1, 2, 3, 4, 5]);
  });

  it("stops on abort between pages and closes the source", async () => {
    const { table, ids } = await openTable();
    const controller = new AbortController();
    let closed = false;
    async function* pages() {
      try {
        yield page(1, 2);
        controller.abort(new Error("client went away"));
        yield page(3, 2);
      } finally {
        closed = true;
      }
    }

    await expect(table.commitPages(pages(), { signal: controller.signal })).rejects.toThrow(
      "client went away",
    );
    expect(closed).toBe(true);
    expect(await ids()).toEqual([1, 2]);
  });

  it("rejects at once when aborted while the source is waiting", async () => {
    const { table } = await openTable();
    const controller = new AbortController();
    const never: AsyncIterable<Row[]> = {
      [Symbol.asyncIterator]: () => ({
        next: () => new Promise<IteratorResult<Row[]>>(() => {}),
        return: async () => ({ done: true, value: undefined }),
      }),
    };

    const result = table.commitPages(never, { signal: controller.signal });
    controller.abort();
    await expect(result).rejects.toMatchObject({ name: "AbortError" });
  });

  it("rejects an already aborted signal and a bad batchSize without pulling the source", async () => {
    const { table } = await openTable();
    let pulled = false;
    function* pages() {
      pulled = true;
      yield page(1, 1);
    }

    await expect(
      table.commitPages(pages(), { signal: AbortSignal.abort(new Error("stop")) }),
    ).rejects.toThrow("stop");
    await expect(table.commitPages([{ id: 1 }], { batchSize: 0 })).rejects.toThrow(
      "batchSize must be a positive integer",
    );
    expect(pulled).toBe(false);
  });

  it("explains a source of rows without batchSize and a source of pages with batchSize", async () => {
    const { table, ids } = await openTable();
    let closed = false;
    async function* rows() {
      try {
        yield { id: 1 };
        yield { id: 2 };
      } finally {
        closed = true;
      }
    }

    await expect(table.commitPages(rows() as never)).rejects.toThrow(
      "yielded a single row, not a page",
    );
    expect(closed).toBe(true);
    await expect(table.commitPages([page(1, 2)] as never, { batchSize: 10 })).rejects.toThrow(
      "Leave batchSize out when the source yields pages",
    );
    expect(await ids()).toEqual([]);
  });
});
