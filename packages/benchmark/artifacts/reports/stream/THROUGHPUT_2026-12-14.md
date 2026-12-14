# Workbook exports compared with 6.0.1

On a 50,000-row flat report, asynchronous buffered export took 115 ms instead of 481 ms, with peak RSS down from 407 to 130 MiB. Streaming 500,000 rows with inline strings took 2.40 s instead of 7.45 s while keeping median peak RSS flat at 209 MiB.

These are medians of three fresh Node 26.12.1 processes per writer and workload, alternating which writer ran first. Both writers used the same harness and default compression settings on macOS, Apple M5, 32 GiB. See the [48 raw measurements](./throughput-2026-12-14.json). Peak RSS is the process high-water mark, including setup and input rows, rather than a heap sample.

## Buffered: 50,000 rows × 7 columns

The [buffered case](../../../scripts/benchmark-buffered.ts) builds the input before starting the timer. It measures workbook construction through the returned bytes, including two formula columns and a summary. The dynamic style sets a number format and makes every third unit price bold. The function accessor reads the same customer name as the property key.

| Output | 6.0.1 | Updated writer | Speedup | Peak RSS, 6.0.1 → updated |
| --- | ---: | ---: | ---: | ---: |
| Async, static style | 481 ms | 115 ms | 4.18× | 407 → 130 MiB |
| Async, dynamic style | 479 ms | 116 ms | 4.13× | 414 → 130 MiB |
| Async, dynamic style and function accessor | 488 ms | 123 ms | 3.97× | 412 → 132 MiB |
| Sync, static style | 485 ms | 236 ms | 2.06× | 412 → 145 MiB |

## Streaming: 11 styled columns, file spool, 5,000 rows per commit

The [streaming case](../../../scripts/benchmark-stream-throughput.ts) includes generating rows, committing each batch and writing the final file. The stacked case expands some records into multiple sheet rows. All counts below are input records.

| Layout and string mode | 6.0.1 | Updated writer | Speedup | Peak RSS, 6.0.1 → updated |
| --- | ---: | ---: | ---: | ---: |
| 200k flat, shared | 2.85 s | 1.25 s | 2.27× | 246 → 242 MiB |
| 200k flat, inline | 3.37 s | 0.99 s | 3.39× | 209 → 200 MiB |
| 200k stacked, inline | 3.51 s | 1.52 s | 2.31× | 438 → 374 MiB |
| 500k flat, inline | 7.45 s | 2.40 s | 3.11× | 209 → 209 MiB |

Large batches compress in 512 KiB blocks during `commit()`. For 200k flat rows with inline strings, finalization fell from 947 ms to 20 ms; for 500k rows, finalization fell from 2,141 ms to 31 ms. Compare total time rather than finalization alone. Across the three 500k updated runs, peak RSS ranged from 206 to 226 MiB, so the median isn't a hard memory cap.

The last workbook from each of the eight cases matched 6.0.1 byte for byte after decompressing every ZIP entry. Different compression block boundaries increased the largest relative file size by 1.26%.

## Reproduce from the repository root

Use Node 26.12.1 and Bun 1.4.4. The [runner](../../../scripts/benchmark-exports.ts) bundles each writer separately with `bun build --target=node`, runs the workloads serially with Node and prints the temporary directory containing `report.json` and the last workbook for each case. The baseline is the 6.0.1 release commit. The updated writer is the checkout containing this report.

```sh
baseline=$(mktemp -d)
git archive 4d00d801 packages/core/src packages/core/package.json | tar -x -C "$baseline"
node packages/benchmark/scripts/benchmark-exports.ts --baseline "$baseline/packages/core" --runs 3
```
