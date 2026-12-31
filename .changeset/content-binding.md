---
'@thomasfosterau/prosekit-svelte': minor
---

`bind:content` works in both directions on `Editor`, `BlockEditor` and `InlineEditor`: assigning a document replaces what the editor shows, and assigning `undefined` empties it. The hidden form input follows.

`BlockEditor` and `InlineEditor` take `fieldUpdate="submit"`, which writes the hidden input's document only as the form is submitted, for very long documents. The default still writes it on every change.
