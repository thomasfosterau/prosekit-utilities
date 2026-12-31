# @thomasfosterau/prosekit-flowchart

## 0.3.1

### Patch Changes

- Updated dependencies [441ba15]
  - @thomasfosterau/prosekit-utilities@0.3.1
  - @thomasfosterau/prosekit-svelte@0.3.1

## 0.3.0

### Patch Changes

- 33d0e61: The flowchart node view decodes a stored payload before drawing it, and `generateFlowchartSvg` leaves out a node whose coordinates are not numbers, so a stored document can no longer put HTML in the editor.
- Updated dependencies [33d0e61]
- Updated dependencies [33d0e61]
  - @thomasfosterau/prosekit-svelte@0.3.0
  - @thomasfosterau/prosekit-utilities@0.3.0

## 0.2.3

### Patch Changes

- 13719cf: `Flowchart` applies a later change to `interactive`, `nodeLabelLabel` or `untitledLabel` to the nodes already on the canvas, and gives new nodes and edges `crypto.randomUUID()` ids.
- 2defe9f: Spell out the one-letter parameter names in the declarations and doc comments, so an editor shows what each argument is. Behaviour is unchanged.
- Updated dependencies [2defe9f]
- Updated dependencies [13719cf]
  - @thomasfosterau/prosekit-utilities@0.2.3
  - @thomasfosterau/prosekit-svelte@0.2.3

## 0.2.2

### Patch Changes

- Updated dependencies [a2adba0]
  - @thomasfosterau/prosekit-svelte@0.2.2

## 0.2.1

### Patch Changes

- 9ae9e90: Trim doc comments to what the signatures don't already say.
- Updated dependencies [9ae9e90]
  - @thomasfosterau/prosekit-utilities@0.2.1
  - @thomasfosterau/prosekit-svelte@0.2.1

## 0.2.0

### Minor Changes

- e603ece: **Breaking:** absence is now modelled with `Option`, and optional members drop `| undefined`.

  - `extractDocumentText`, `extractMentions` and `extractCitations` take the document itself (`NodeJSON | DocumentJSON`) instead of `… | null | undefined`. To read a nullable column, lift it at the read: `Option.fromNullishOr(row.body).pipe(Option.map(extractDocumentText))`. They still tolerate a missing `content` and malformed entries.
  - Options-object members are now `readonly x?: T`, not `readonly x?: T | undefined`. This covers `defineDocumentEnvelope`'s `label`, `defineAllowList`'s `checkLinkHref`, `isSafeHref`'s `schemes`, `extractDocumentText`'s `separator`, `createMarkdownSerialiser`'s `blocks` / `inlines` / `marks`, `DocumentSchemaOptions`, `HtmlRendererOptions`, and the flowchart's `FlowchartSvgLabels`. `NodeJSON` / `MarkJSON` use ProseMirror's own bare `?:`. Under `exactOptionalPropertyTypes`, a caller that passes an explicit `undefined` (`{ label: maybeLabel }`) must now spread the member in only when it is defined.

  Nothing changes at runtime, and neither the derivation nor any node or mark spec changes.

- 21da31e: The `prosekit` peer range is now `^0.23.0` (was `^0.22.2`), and the `@prosekit/pm` peer range is now `^0.1.21` (was `^0.1.19`), so prosekit 0.23 satisfies them. Every gate already ran against prosekit 0.23.0 / `@prosekit/pm` 0.1.21, so no code changes. 0.22.x is no longer admitted: a fresh install of it resolves two copies of `@prosekit/core`, which fails ProseKit's own assertion, so it can't be supported. Upgrade prosekit to 0.23 alongside this release.

### Patch Changes

- a40675f: The published package now includes its `CHANGELOG.md`, so the release notes can be read from `node_modules`. No code changes.
- 66cd1ee: `flowchartToolbarItem()` and `flowchartSlashCommand()` no longer throw when the editor's grammar has no `flowchart` node. ProseKit's `insertNode` throws `Cannot find ProseMirror node type "flowchart"` for a type the schema lacks, so the entries now check the schema first and only refocus the editor, as their documentation already said.
- Updated dependencies [06cbf7e]
- Updated dependencies [a40675f]
- Updated dependencies [20df3b2]
- Updated dependencies [e603ece]
- Updated dependencies [21da31e]
- Updated dependencies [7063e0f]
- Updated dependencies [175b783]
- Updated dependencies [3ba4763]
- Updated dependencies [36cdb15]
- Updated dependencies [1e12a89]
  - @thomasfosterau/prosekit-utilities@0.2.0
  - @thomasfosterau/prosekit-svelte@0.2.0

## 0.1.0

### Minor Changes

- 0493282: Built and tested against `effect@4.0.0-rc.118`; the `effect` peer range is `>=4.0.0-rc.118`. No public API changed.
- 5aa1d54: First release of the flowchart block (`0.0.0` → `0.1.0`; the package has never been published), split into its own package because it needs `@xyflow/svelte` (a required peer) that the editor package must stay free of.

  - **`./node`** (no Svelte, no xyflow): the `FlowchartData` / `FlowchartNode` / `FlowchartEdge` schemas, `EMPTY_FLOWCHART`, `parseFlowchartData`, `generateFlowchartSvg` (server-renderable, labels as options), `defineFlowchart` (node spec + `updateFlowchartData`), `FLOWCHART_ATTRIBUTE_OVERRIDES`, `postProcessFlowcharts` (the `createHtmlRenderer` hook) and `flowchartMarkdown`.
  - **root**: `Flowchart` (the xyflow canvas; `resetTo`, `getSnapshot`, `addNode`), `EditableNode`, `FlowchartEditDialog` (bits-ui `Dialog`, every string a prop), `FlowchartNodeView` + `defineFlowchartNodeView()`, `flowchartToolbarItem()` and `flowchartSlashCommand()` for `@thomasfosterau/prosekit-svelte`'s toolbar.

- c80bb9c: `FlowchartEditDialog` now accepts the native attributes of its dialog element (`id`, `data-*`, `aria-*`, …) and spreads them on bits-ui's `Dialog.Content` (`role="dialog"`), where `class` already merges. bits-ui's `role`, `aria-modal`, `aria-labelledby` (the title) and `aria-describedby` (the help text) still win.

### Patch Changes

- 80f4cdd: Documentation only: every Svelte component now carries a one-line `@component` doc that editors show on hover; `documentTextSql`, `documentColumn`, `FlowchartSvgLabels` and `parseFlowchartData` have hover summaries free of app-specific names; the package READMEs drop contributor-only sections and no longer overstate which components spread native attributes.
- 207f1ac: Tested against `effect@4.0.0`; peer floor unchanged (`>=4.0.0-rc.118`). No source change: the derived document schema encodes and decodes stored-document fixtures byte-identically to `4.0.0-rc.118`.
- 977fa55: The `effect` peer range is now `^4.0.0` (was `>=4.0.0-rc.118`), per the peer-range policy: no dependency needs more (`drizzle-orm`, the `./drizzle` entry's peer, accepts `effect >=4.0.0`), and the type gate, the core's suite, the browser suites, the build and `check:dist` pass against effect 4.0.0. Only the range's form changes: it no longer admits Effect 5 or the 4.0.0 release candidates. No code changes.
- 27f7fb8: `FLOWCHART_ATTRIBUTE_OVERRIDES` (from `./node`) is now typed by its exact shape, `{ readonly flowchart: { readonly data: RequiredAttribute } }`, instead of the open `AttributeOverrides` record. Its value is unchanged and it is still accepted wherever an `AttributeOverrides` is, including `mergeAttributeOverrides`.
- 2da48c9: The module-load calls to `required(…)` in `STANDARD_ATTRIBUTE_OVERRIDES`, `MENTION_ATTRIBUTE_OVERRIDES` and `FLOWCHART_ATTRIBUTE_OVERRIDES`, and to `createMarkdownSerialiser()` behind `toMarkdown`, now carry a `/* @__PURE__ */` annotation in the published `dist/`. A consumer's bundler can now drop `toMarkdown`, `MENTION_ATTRIBUTE_OVERRIDES` and `FLOWCHART_ATTRIBUTE_OVERRIDES` when they're unused. `STANDARD_ATTRIBUTE_OVERRIDES` is still kept, because its arguments include un-annotated `Schema.*` calls. No behaviour change: the only difference in the emitted JavaScript is those comments.
- 41b0909: Every call to Effect's `Schema` that runs when a `./node` module loads now carries a `/* @__PURE__ */` annotation in the published `dist/`: the `FlowchartNode` / `FlowchartEdge` / `FlowchartData` schemas and the payload's JSON decoders and encoder. A bundler that honours the annotation can drop the ones a consumer doesn't use. Measured with esbuild 0.28.2: a bundle that imports only `EMPTY_FLOWCHART` from `./node` no longer pulls in Effect's `Schema` module (74,159 → 42 bytes minified), and one that imports only `FlowchartEdge` no longer keeps `FlowchartNode` or `FlowchartData`. No behaviour change: the emitted JavaScript changes only by those comments and two line breaks, and the `.d.ts` files are unchanged.
- fe2af1f: Fixes from type-aware linting, with no change in behaviour: optional parameters drop a redundant `| undefined` (`extractDocumentText`, `isSafeHref`, `createDefaultToolbarItems`, `createDefaultSlashCommands`), `ToolbarEditor` is written over `Editor` rather than `Editor<any>` (the same type), and the flowchart edit dialog loads its canvas through an async function.
- Updated dependencies [9f91e10]
- Updated dependencies [cc59604]
- Updated dependencies [c80bb9c]
- Updated dependencies [80f4cdd]
- Updated dependencies [207f1ac]
- Updated dependencies [977fa55]
- Updated dependencies [0493282]
- Updated dependencies [5aa1d54]
- Updated dependencies [5aa1d54]
- Updated dependencies [9a1f39f]
- Updated dependencies [7a7ce2f]
- Updated dependencies [2da48c9]
- Updated dependencies [e13afc2]
- Updated dependencies [fe2af1f]
  - @thomasfosterau/prosekit-svelte@0.1.0
  - @thomasfosterau/prosekit-utilities@0.1.0
