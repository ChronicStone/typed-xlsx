---
"typed-xlsx": patch
---

URL image columns (`type: "image", source: "url"`) now write `_xlfn.IMAGE(...)`, the name Excel stores for this newer function, like `fx.call("IMAGE", ...)` already did. Written as `IMAGE(...)`, the cell could show `#NAME?` until it was edited.
