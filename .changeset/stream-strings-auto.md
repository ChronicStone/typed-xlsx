---
"typed-xlsx": minor
---

Streams now default to `strings: "auto"`, which shares strings through `sharedStrings.xml` until the table holds 65,536 distinct strings or 4,194,304 characters, then writes new strings inline while strings already in the table stay shared. Before, the default kept every distinct string in memory until the end: on 1,000,000 rows × 6 columns with four unique strings per row, peak memory drops from 821 MiB to 260 MiB and the file from 37.6 MiB to 34.6 MiB (Node 26, median of 5 runs of `node scripts/benchmark-stream-strings.ts` in `packages/benchmark`). Below the limits the file is unchanged. Pass `strings: "shared"` to keep the old behavior.

`memoryProfile` is deprecated: `"balanced"` is `strings: "auto"`, `"low-memory"` is `strings: "inline"` and `"compact-file"` is `strings: "shared"`. A `bigint` beyond `Number.MAX_SAFE_INTEGER` is now written as its digits in every string mode; before, an inline stream wrote a shared-string index with no `sharedStrings.xml`, and stream summaries pointed at the first shared string.
