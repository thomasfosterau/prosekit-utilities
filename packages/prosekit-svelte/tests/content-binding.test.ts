/**
 * `bind:content` from the parent's side: what the parent assigns is what the
 * editor shows and what the form posts.
 */

import { expect, test } from 'vite-plus/test';
import { userEvent } from 'vite-plus/test/browser';
import { render } from 'vitest-browser-svelte';
import BoundEditorsFixture from './fixtures/BoundEditorsFixture.svelte';
import { boundContent, hiddenInputValue, proseMirror, typeInEditor } from './helpers.ts';

const block = (text: string) => ({
  type: 'blockDocument',
  content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
});

/** The text the editor shows. */
const shown = (): string => proseMirror().element().textContent ?? '';

/** What the form would post for `body`. */
const posted = (): string => {
  const form = document.querySelector('form');
  if (form === null) throw new Error('no form is mounted');
  const body = new FormData(form).get('body');
  return typeof body === 'string' ? body : '';
};

test.each(['change', 'submit'] as const)(
  'a parent write replaces the document, and the form posts it (%s)',
  async (fieldUpdate) => {
    const screen = await render(BoundEditorsFixture, { next: block('Draft'), fieldUpdate });
    await typeInEditor('Typed');
    expect(JSON.parse(posted())).toMatchObject(block('Typed'));

    await screen.getByRole('button', { name: 'set' }).click();
    await expect.poll(shown).toBe('Draft');
    expect(JSON.parse(posted())).toMatchObject(block('Draft'));

    await typeInEditor('!');
    await expect.element(proseMirror()).toHaveTextContent('!');
    expect(JSON.stringify(boundContent())).toContain('!');
    expect(posted()).toContain('!');
  },
);

test('assigning `undefined` empties the editor, not back to `defaultContent`', async () => {
  const screen = await render(BoundEditorsFixture, {
    next: block('Draft'),
    defaultContent: block('Default'),
  });
  await typeInEditor('Typed');

  await screen.getByRole('button', { name: 'clear' }).click();

  await expect.poll(shown).toBe('');
  expect(boundContent()).toMatchObject({ type: 'doc' });
  expect(hiddenInputValue('body')).toEqual({
    type: 'blockDocument',
    content: [expect.objectContaining({ type: 'paragraph' })],
  });
});

test('clearing an editor the user already emptied posts the empty document', async () => {
  const screen = await render(BoundEditorsFixture, {
    next: block('Draft'),
    defaultContent: block('Default'),
  });
  await proseMirror().click();
  await userEvent.keyboard('{ControlOrMeta>}a{/ControlOrMeta}{Backspace}');
  await expect.poll(shown).toBe('');

  await screen.getByRole('button', { name: 'clear' }).click();

  await expect.poll(posted).not.toContain('Default');
});

test('writing the document the editor already shows leaves the caret alone', async () => {
  const screen = await render(BoundEditorsFixture, { next: block('Typed') });
  await typeInEditor('Typed');

  await screen.getByRole('button', { name: 'set' }).click();
  // Back to the editor by focus, not by a click, which would move the caret.
  document.querySelector<HTMLElement>('.ProseMirror')?.focus();
  await userEvent.keyboard('!');

  await expect.poll(shown).toBe('Typed!');
});

test('an inline editor follows its parent too', async () => {
  const next = { type: 'inlineDocument', content: [{ type: 'text', text: 'Title' }] };
  const screen = await render(BoundEditorsFixture, { editor: 'inline', next });

  await screen.getByRole('button', { name: 'set' }).click();

  await expect.poll(shown).toBe('Title');
  expect(hiddenInputValue('body')).toMatchObject(next);
});

test('`fieldUpdate="submit"` leaves the input as rendered until the form is read', async () => {
  await render(BoundEditorsFixture, {
    next: block('Draft'),
    defaultContent: block('Default'),
    fieldUpdate: 'submit',
  });
  await typeInEditor('Typed');

  expect(hiddenInputValue('body')).toEqual(block('Default'));
  expect(posted()).toContain('Typed');
});
