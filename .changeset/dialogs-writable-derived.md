---
'@thomasfosterau/prosekit-svelte': patch
---

`LinkDialog` and `ImageDialog` seed their fields from writable `$derived` values instead of an `$effect`: each open still starts from the caller's `href` / `title` / `src`, without the error.
