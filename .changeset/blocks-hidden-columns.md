---
"typed-xlsx": patch
---

Sheet blocks write only in visible columns. A block's column count, whether it comes from its content, its `width`, or the table it sits above or below, counts visible columns: every title, field and KPI starts in a visible column, a tile's span counts visible columns only, a merged cell may run over the hidden columns between them, and the logo goes in the first visible column. A block above or below a table spans the table's visible columns. A block over hidden columns of a table without being placed against it takes as many visible columns as it needs, skipping the hidden ones. A block placed above or below a table whose columns are all hidden throws, naming the block and the table. Before, a KPI or field that landed in a hidden column did not show.
