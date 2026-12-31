---
'@thomasfosterau/prosekit-utilities': minor
---

`toMarkdown` and `createMarkdownSerialiser` now write Markdown that reads back as the document it came from.

- **Security.** Text marked as code can no longer end its code span, and a link or image URL can no longer end its destination, so neither can inject HTML or a second link.
- **Emphasis.** A mark over several runs opens and closes once, and spaces at its edges move outside it. Where no Markdown delimiter can work, such as bold punctuation inside a word, the output is the `<strong>`, `<em>` or `<del>` element instead.
- **Lists.** Nested blocks are indented to their item's content, blocks keep their document order, and numbering restarts when the kind of list changes.
- **Breaks and spaces.** Headings, table cells and `inline()` turn a hard break into a space. A break at the end of a block is dropped, and a paragraph's leading spaces are kept.
- `escapeMarkdown` also escapes `&` and the `://` of a bare URL, and turns a line ending into a space.

`isSafeHref` now rejects a path that a browser reads as another site once it drops the tab or line ending in it, such as `/\t/evil.example`.

The allow-list walk is faster, and `extractMentions` and `extractCitations` decode only mentions and citations.
