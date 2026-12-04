export interface CommitPagesOptions {
  /** Stops after the page being committed; pages committed before stay written. */
  signal?: AbortSignal;
  /**
   * Set when the source yields one row at a time (a database cursor): rows are grouped into pages
   * of this many before each commit. Leave it out when the source yields pages.
   */
  batchSize?: number;
}

export interface CommitPagesResult {
  /** Number of commits made. Empty pages are skipped. */
  pages: number;
  /** Number of rows committed. */
  rows: number;
}

type AnyIterable<T> = Iterable<T> | AsyncIterable<T>;
type AnyIterator<T> = Iterator<T> | AsyncIterator<T>;

/**
 * Commits a source of pages (or, with `batchSize`, of rows) one page at a time through `commit`.
 * The source is not pulled again until the previous commit resolves, so a slow writer slows the
 * reader down. On abort or on an error, the source's iterator is closed, like a `for await` loop
 * would, and the promise rejects with the abort reason or the error.
 */
export async function commitPages<TRow>(
  commit: (rows: readonly TRow[]) => Promise<void>,
  source: AnyIterable<readonly TRow[]> | AnyIterable<TRow>,
  options: CommitPagesOptions = {},
): Promise<CommitPagesResult> {
  const { signal, batchSize } = options;
  if (batchSize !== undefined && !(Number.isSafeInteger(batchSize) && batchSize > 0)) {
    throw new RangeError(`commitPages(): batchSize must be a positive integer, got ${batchSize}.`);
  }
  signal?.throwIfAborted();

  const iterator: AnyIterator<readonly TRow[] | TRow> =
    Symbol.asyncIterator in source
      ? (source as AsyncIterable<readonly TRow[] | TRow>)[Symbol.asyncIterator]()
      : (source as Iterable<readonly TRow[] | TRow>)[Symbol.iterator]();
  const result: CommitPagesResult = { pages: 0, rows: 0 };
  // Whether the iterator finished or failed by itself, in which case it must not be closed.
  let finished = false;
  // Whether an abort interrupted a pending `next()`.
  let pulling = false;

  const commitPage = async (page: readonly TRow[]) => {
    if (page.length === 0) return;
    await commit(page);
    result.pages += 1;
    result.rows += page.length;
    signal?.throwIfAborted();
  };

  try {
    let pending: TRow[] = [];
    for (;;) {
      pulling = true;
      const step = await nextStep(iterator, signal, () => {
        finished = true;
      });
      pulling = false;
      // The source may abort while producing this page (the signal fires inside `next()`).
      signal?.throwIfAborted();
      if (step.done) {
        finished = true;
        break;
      }
      if (batchSize === undefined) {
        if (!Array.isArray(step.value)) {
          throw new TypeError(
            "commitPages(): the source yielded a single row, not a page (an array of rows). Pass { batchSize } when the source yields one row at a time.",
          );
        }
        await commitPage(step.value as readonly TRow[]);
        continue;
      }
      if (Array.isArray(step.value)) {
        throw new TypeError(
          "commitPages(): the source yielded an array, but { batchSize } is for a source that yields one row at a time. Leave batchSize out when the source yields pages.",
        );
      }
      pending.push(step.value as TRow);
      if (pending.length >= batchSize) {
        const page = pending;
        pending = [];
        await commitPage(page);
      }
    }
    await commitPage(pending);
    return result;
  } catch (error) {
    if (!finished) {
      const closing = closeIterator(iterator);
      // An async generator only returns once its pending `next()` settles, which may be never.
      if (!pulling) await closing;
    }
    throw error;
  }
}

/** Pulls the next item, rejecting as soon as `signal` aborts even if the source is still waiting. */
async function nextStep<T>(
  iterator: AnyIterator<T>,
  signal: AbortSignal | undefined,
  onSourceError: () => void,
): Promise<IteratorResult<T>> {
  const next = Promise.resolve(iterator.next()).catch((error: unknown) => {
    onSourceError();
    throw error;
  });
  if (!signal) return await next;
  if (signal.aborted) {
    next.catch(() => {});
    throw signal.reason;
  }

  let onAbort: (() => void) | undefined;
  const aborted = new Promise<never>((_, reject) => {
    onAbort = () => reject(signal.reason);
    signal.addEventListener("abort", onAbort, { once: true });
  });
  try {
    return await Promise.race([next, aborted]);
  } finally {
    signal.removeEventListener("abort", onAbort!);
  }
}

/** Asks the source to clean up (a generator runs its `finally`, a cursor closes). Never throws. */
async function closeIterator<T>(iterator: AnyIterator<T>) {
  try {
    await iterator.return?.();
  } catch {
    // A failing `return()` must not hide the original error.
  }
}
