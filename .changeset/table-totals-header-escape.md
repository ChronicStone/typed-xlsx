---
"typed-xlsx": patch
---

Excel table totals-row formulas now work when a header contains `[`, `]`, `#` or `'`, such as `Price [USD]`, `Order #1` or `Q1'26`. These characters are escaped with `'` as in calculated columns, and the formula names the table (`SUBTOTAL(109,orders[Amount])`), as Excel stores it. Before, LibreOffice showed `Err:508` or `Err:507` in those totals.
