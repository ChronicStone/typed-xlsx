# Stream throughput on 6.0

Measured on `next/6.0` at commit `2b234f8`, with the same harness, schema and data as the [September report](./THROUGHPUT_2026-09-22.md): `scripts/benchmark-stream-throughput.ts`, 11 styled columns, flat layout, batches of 5,000 rows, file spooling. Node 24.13.0 on an Apple M5 with 32 GiB of RAM, macOS. The harness was bundled with `bun build --target=node` and run with Node. Other processes were running on the machine, so treat these as upper bounds.

The 200,000-row rows are medians of three runs. The 500,000-row row is a single run, a scaling check rather than a stable estimate. Raw measurements are in [throughput-2026-12-06.json](./throughput-2026-12-06.json).

| Workload | Total | Row commit | Finalize | CPU | Peak RSS | Sampled heap |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 200k flat, inline strings | 2.91 s | 1.86 s | 0.91 s | 3.55 s | 268 MiB | 89 MiB |
| 200k flat, shared strings | 2.27 s | 1.29 s | 0.80 s | 2.65 s | 390 MiB | 183 MiB |
| 500k flat, inline strings | 7.35 s | 4.85 s | 2.15 s | 8.18 s | 273 MiB | 89 MiB |

Compared with September (5.x writer at `382c792`): 200k inline went from 3.72 s to 2.91 s, 200k shared from 3.45 s to 2.27 s, and 500k inline from 9.30 s to 7.35 s. Peak memory is about the same. Inline strings keep memory flat from 200k to 500k rows; shared strings, images, merged cells and hyperlinks still keep data in memory.
