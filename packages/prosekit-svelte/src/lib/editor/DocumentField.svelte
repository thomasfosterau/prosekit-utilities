<!-- @component The hidden form input that carries an editor's document as JSON, in the application's envelope. Internal to `BlockEditor` and `InlineEditor`. -->

<script lang="ts">
  import { fromEditorDocument, type NodeJSON } from '@thomasfosterau/prosekit-utilities';
  import type { Attachment } from 'svelte/attachments';

  interface Props {
    name: string;
    /** The envelope `type` of the stored document. */
    documentType: string;
    /** The current document, in either shape; `undefined` posts nothing. */
    current: NodeJSON | undefined;
    /** When the field is written: on every change, or as its form is read. */
    fieldUpdate: 'change' | 'submit';
  }

  let { name, documentType, current, fieldUpdate }: Props = $props();

  const serialise = (): string | undefined =>
    current === undefined ? undefined : JSON.stringify(fromEditorDocument(documentType)(current));

  const onChange = $derived(fieldUpdate === 'change' ? serialise() : undefined);

  // What the page was rendered with, for a form posted without JavaScript.
  // svelte-ignore state_referenced_locally
  const initial = serialise();

  function write({ formData }: FormDataEvent): void {
    const value = serialise();
    if (value !== undefined) formData.set(name, value);
  }

  // `formdata` fires on submission and on `new FormData(form)` alike.
  const writeOnSubmit: Attachment<HTMLInputElement> = ({ form }) => {
    form?.addEventListener('formdata', write);
    return () => form?.removeEventListener('formdata', write);
  };
</script>

{#if fieldUpdate === 'submit'}
  <input
    type="hidden"
    {name}
    value={initial}
    disabled={initial === undefined}
    {@attach writeOnSubmit}
  />
{:else if onChange !== undefined}
  <input type="hidden" {name} value={onChange} />
{/if}
