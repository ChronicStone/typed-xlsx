---
"typed-xlsx": patch
---

Faster exports, and less memory for side-by-side stream tables.

**Changed behaviour:** a fixed `style` object on a column is now read once per export, when the table writes its first row. Changing that object between stream commits no longer affects later rows; use a style function (`style: (row) => ...`) for styles that change.

- Stream tables placed side by side (`tablesPerRow`) no longer load every row into memory when the workbook is finalized. Two 100k-row tables side by side peaked at 101 MiB instead of 241 MiB and finalized in 490 ms instead of 1.3 s.
- Stream tables with a title or group headers finalize as fast as tables without one (200k rows: 423 ms instead of 1,038 ms).
- A plain formula summary such as a SUM no longer keeps an entry for every committed row. Row-aware summaries (`column.rows()`) keep one number per record, and only when records span sub-rows.
- `sharedStrings.xml` is written in chunks by the stream writer instead of as one large string.
- Formulas, fixed column styles, badge and checkbox styles and dot-path accessors do less work per row, and the buffered writer no longer sorts the cells of every row. A 50k-row, 7-column export with formulas and a badge went from about 670 to 430 ms streamed and from 760 to 570 ms buffered.

Not every export uses less memory. A streamed `commit()` now holds its whole batch, already encoded, until it is written, so that a failing batch leaves nothing behind. For a single stream table whose records span sub-rows, 200k records in batches of 5,000 peaked about 8% higher than 5.2.0 (451 to 488 MiB RSS), with or without cell padding. The extra memory is the batch waiting for the garbage collector, not data kept per row, so smaller batches lower it.
