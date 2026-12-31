<!-- Editors in a form whose bound `content` the parent also writes: `set` and
     `clear` stand for a loaded draft and a form reset after submitting. -->
<script lang="ts">
  import type { NodeJSON } from '@thomasfosterau/prosekit-utilities';
  import BlockEditor from '../../src/lib/editor/BlockEditor.svelte';
  import InlineEditor from '../../src/lib/editor/InlineEditor.svelte';

  interface Props {
    editor?: 'block' | 'inline';
    next: NodeJSON;
    defaultContent?: NodeJSON | undefined;
    fieldUpdate?: 'change' | 'submit' | undefined;
  }

  let { editor = 'block', next, defaultContent, fieldUpdate }: Props = $props();

  let content = $state<NodeJSON | undefined>();
  const Editor = $derived(editor === 'block' ? BlockEditor : InlineEditor);
</script>

<form>
  <Editor name="body" bind:content {defaultContent} {fieldUpdate} />
</form>
<button type="button" onclick={() => (content = next)}>set</button>
<button type="button" onclick={() => (content = undefined)}>clear</button>
<pre data-testid="content">{content === undefined ? '' : JSON.stringify(content)}</pre>
