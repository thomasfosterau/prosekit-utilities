---
'@thomasfosterau/prosekit-utilities': patch
---

`inlineDocumentText` no longer throws on malformed JSON (a `null` or non-object child, a non-array `content`); like `extractDocumentText`, it reads such entries as no text.
