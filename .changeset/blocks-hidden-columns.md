---
"typed-xlsx": patch
---

Sheet blocks write only in visible columns. A block above or below a table with `hidden` columns is laid out on the table's visible columns: every title, field and KPI starts in a visible column, a tile's span counts visible columns only, and a merged cell may run over the hidden columns between them. The logo goes in the first visible column. A block over a table whose columns are all hidden throws, naming the block and the table. Before, a KPI or field that landed in a hidden column did not show.
