<!-- @component An `Editor` on the block-document grammar with the default toolbar (`toolbar`, default `true`), the envelope remap (`documentType`, default `'blockDocument'`, ⇄ `doc`) and, given `name`, a hidden form input carrying the document JSON. -->

<!--
  BlockEditor — an `Editor` on the block-document grammar, with the default
  toolbar and a hidden form input.

  Two things it adds over `Editor`.

  The envelope remap. A stored document's root `type` is the application's
  own name for the surface (`blockDocument` by default); a compiled
  ProseMirror schema's top node is always `doc`. `Editor` rewrites whatever it
  is given to `doc` on the way in, and the hidden input always carries the
  application envelope. Feeding the stored envelope straight into ProseKit throws
  `RangeError: Unknown node type: blockDocument`.

  The hidden input. Given a `name`, the editor is a progressive-enhancement
  form field: the JSON of the current document, in the application's envelope,
  posts with the form.

  `toolbar` is one prop carrying both halves of the design: `true` (the
  default) renders `BlockToolbar`, `false` renders none, and a snippet —
  which is what `{#snippet toolbar()}` on the call site passes — replaces it.
-->
<script lang="ts">
  import type { NodeJSON } from '@thomasfosterau/prosekit-utilities';
  import { defineBlockDocumentExtension } from '@thomasfosterau/prosekit-utilities/prosekit';
  import type { Extension } from 'prosekit/core';
  import type { Snippet } from 'svelte';
  import type { HTMLAttributes } from 'svelte/elements';
  import BlockToolbar from '../toolbar/BlockToolbar.svelte';
  import type { SlashCommand, ToolbarItem, ToolbarSeparator } from '../toolbar/items.ts';
  import DocumentField from './DocumentField.svelte';
  import EditorMount from './Editor.svelte';

  // The wrapper's native attributes (`id`, `data-*`, `aria-*`, …) pass
  // through to `Editor`, which spreads them on its `<div>`. `children` is
  // omitted and redeclared, and `aria-label` / `aria-labelledby` omitted
  // because `label` / `labelledBy` own the accessible name, for the reasons
  // `Editor` gives.
  interface Props extends Omit<
    HTMLAttributes<HTMLDivElement>,
    'children' | 'aria-label' | 'aria-labelledby'
  > {
    /**
     * The grammar. Omitted, `defineBlockDocumentExtension()` — built lazily,
     * so an application passing its own never constructs the default.
     */
    extension?: Extension | undefined;
    /** The envelope `type` of the stored document. */
    documentType?: string | undefined;
    /**
     * Two-way bound current content. It is written in editor (`doc`) shape;
     * assign it a document in either shape to replace what the editor shows,
     * or `undefined` to empty it.
     */
    content?: NodeJSON | undefined;
    /** Content the editor is created with, in either shape. */
    defaultContent?: NodeJSON | undefined;
    /** Form field name. Given one, a hidden input carries the document's JSON. */
    name?: string | undefined;
    /**
     * When the hidden input is written. `'change'` (the default) keeps its
     * `value` current on every edit. `'submit'` writes the document only as
     * the form is submitted or read with `new FormData(form)`, which saves
     * serialising a very long document on every keystroke; `input.value`
     * then stays what the page was rendered with.
     */
    fieldUpdate?: 'change' | 'submit' | undefined;
    /** The toolbar's items. Passed to the default `BlockToolbar`. */
    items?: ReadonlyArray<ToolbarItem | ToolbarSeparator> | undefined;
    /** The insert menu's entries. Passed to the default `BlockToolbar`. */
    slashCommands?: ReadonlyArray<SlashCommand> | undefined;
    /** `true` for the default toolbar, `false` for none, a snippet to replace it. */
    toolbar?: boolean | Snippet<[]> | undefined;
    /** Accessible name of the wrapper. */
    label?: string | undefined;
    /**
     * The `id` (or space-separated `id`s) of the visible element that names
     * the wrapper, rendered as `aria-labelledby`. Wins over `label`, which
     * stays the fallback name if no element has the id.
     */
    labelledBy?: string | undefined;
    /** Extra classes on the wrapper. */
    class?: string | undefined;
    /** Rendered after the toolbar, inside the editor's provider. */
    children?: Snippet<[]> | undefined;
  }

  let {
    extension,
    documentType = 'blockDocument',
    content = $bindable(),
    defaultContent,
    name,
    fieldUpdate = 'change',
    items,
    slashCommands,
    toolbar = true,
    label,
    labelledBy,
    class: className,
    children,
    ...rest
  }: Props = $props();

  // Built here rather than in the prop default so an application that passes
  // its own extension never constructs the stock one, and so the grammar is
  // captured once — `Editor` creates its editor once for the same reason.
  // svelte-ignore state_referenced_locally
  const resolvedExtension = extension ?? defineBlockDocumentExtension();
</script>

<EditorMount
  {...rest}
  bind:content
  extension={resolvedExtension}
  {defaultContent}
  {label}
  {labelledBy}
  class={className}
>
  {#if toolbar === true}
    <BlockToolbar {items} {slashCommands} />
  {:else if typeof toolbar === 'function'}
    {@render toolbar()}
  {/if}
  {#if children}
    {@render children()}
  {/if}
</EditorMount>

{#if name !== undefined}
  <DocumentField {name} {documentType} {fieldUpdate} current={content ?? defaultContent} />
{/if}
