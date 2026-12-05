---
"typed-xlsx": minor
---

Auto-sized number columns now take the width of the number as it is displayed. A currency or thousands format such as `#,##0.00 "EUR"` was measured from the bare number and showed `###`; a short format such as `0.00` on `0.1 + 0.2` made the column far too wide. Chinese, Japanese and Korean characters now count as two characters wide, and `bigint` values are measured instead of counting as empty.
