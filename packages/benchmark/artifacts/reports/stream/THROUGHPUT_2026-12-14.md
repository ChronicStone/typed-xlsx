# Workbook exports compared with 6.0.1

On a 50,000-row flat report, asynchronous buffered export took 93 ms instead of 459 ms. Streaming 500,000 rows with inline strings took 3.41 s instead of 8.44 s, but peak RSS rose from 200 to 311 MiB.

These are medians of three fresh Node 26.12.1 processes per writer and workload, alternating which writer ran first. Both writers used the same harness and default compression settings on macOS, Apple M5, 32 GiB. See the [48 raw measurements](./throughput-2026-12-14.json). Peak RSS is the process high-water mark, including setup and input rows, rather than a heap sample.

## Buffered: 50,000 rows × 7 columns

The [buffered case](../../../scripts/benchmark-buffered.ts) builds the input before starting the timer. It measures workbook construction through the returned bytes, including two formula columns and a summary. The dynamic style sets a number format and makes every third unit price bold. The function accessor reads the same customer name as the property key.

| Output | 6.0.1 | Updated writer | Speedup | Peak RSS, 6.0.1 → updated |
| --- | ---: | ---: | ---: | ---: |
| Async, static style | 459 ms | 93 ms | 4.94× | 412 → 137 MiB |
| Async, dynamic style | 439 ms | 106 ms | 4.14× | 411 → 155 MiB |
| Async, dynamic style and function accessor | 439 ms | 106 ms | 4.14× | 411 → 155 MiB |
| Sync, static style | 454 ms | 213 ms | 2.13× | 412 → 160 MiB |

## Streaming: 11 styled columns, file spool, 5,000 rows per commit

The [streaming case](../../../scripts/benchmark-stream-throughput.ts) includes generating rows, committing each batch and writing the final file. The stacked case expands some records into multiple sheet rows. All counts below are input records.

| Layout and string mode | 6.0.1 | Updated writer | Speedup | Peak RSS, 6.0.1 → updated |
| --- | ---: | ---: | ---: | ---: |
| 200k flat, shared | 2.43 s | 0.94 s | 2.58× | 244 → 269 MiB |
| 200k flat, inline | 3.09 s | 1.19 s | 2.59× | 205 → 236 MiB |
| 200k stacked, inline | 3.45 s | 1.91 s | 1.81× | 364 → 409 MiB |
| 500k flat, inline | 8.44 s | 3.41 s | 2.47× | 200 → 311 MiB |

Large batches now compress during `commit()`. For 200k flat rows with inline strings, finalization fell from 1,042 ms to 26.5 ms. Compare total time rather than finalization alone. Peak RSS varied from 223 to 309 MiB across those three updated runs, so the median isn't a memory limit.

The last workbook from each of the eight cases matched 6.0.1 byte for byte after decompressing every ZIP entry. Different compression block boundaries increased the largest relative file size by 0.72%.

## Reproduce from the repository root

Use Node 26.12.1 and Bun 1.4.4. The [runner](../../../scripts/benchmark-exports.ts) bundles each writer separately with `bun build --target=node`, runs the workloads serially with Node and prints the temporary directory containing `report.json` and the last workbook for each case. The baseline is the 6.0.1 release commit. The updated writer is the checkout containing this report.

```sh
baseline=$(mktemp -d)
git archive 4d00d801 packages/core/src packages/core/package.json | tar -x -C "$baseline"
node packages/benchmark/scripts/benchmark-exports.ts --baseline "$baseline/packages/core" --runs 3
```
