---
"typed-xlsx": patch
---

Auto-sized date columns now take the width of the date as it is displayed. A `yyyy-mm-dd` column was sized for the ISO text (`2026-11-30T00:00:00.000Z`) and came out about three times too wide; it is now sized from its number format.
