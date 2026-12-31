---
'@thomasfosterau/prosekit-flowchart': patch
---

The flowchart node view decodes a stored payload before drawing it, and `generateFlowchartSvg` leaves out a node whose coordinates are not numbers, so a stored document can no longer put HTML in the editor.
