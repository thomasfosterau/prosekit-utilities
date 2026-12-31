/**
 * What the Markdown means: each document is serialised, read back with an
 * independent CommonMark and GFM parser, and compared with where it started.
 */

import { it } from '@effect/vitest';
import * as Array from 'effect/Array';
import * as Match from 'effect/Match';
import * as Predicate from 'effect/Predicate';
import * as Schema from 'effect/Schema';
import { describe, expect } from 'vite-plus/test';
import type { DocumentJSON, MarkJSON, NodeJSON } from '../src/json.ts';
import { toMarkdown } from '../src/markdown/index.ts';
import { meaningOf, readMarkdown } from './markdown-reader.ts';

const block = (...content: ReadonlyArray<NodeJSON>): DocumentJSON => ({
  type: 'blockDocument',
  content,
});
const text = (value: string, ...marks: ReadonlyArray<MarkJSON | string>): NodeJSON => ({
  type: 'text',
  text: value,
  marks: marks.map((mark) => (Predicate.isString(mark) ? { type: mark } : mark)),
});
const link = (href: string): MarkJSON => ({ type: 'link', attrs: { href } });
const hardBreak: NodeJSON = { type: 'hardBreak' };
const para = (...content: ReadonlyArray<NodeJSON>): NodeJSON => ({ type: 'paragraph', content });
const node = (type: string, ...content: ReadonlyArray<NodeJSON>): NodeJSON => ({ type, content });
const heading = (level: number, ...content: ReadonlyArray<NodeJSON>): NodeJSON => ({
  type: 'heading',
  attrs: { level },
  content,
});
const item = (
  attrs: NonNullable<NodeJSON['attrs']>,
  ...content: ReadonlyArray<NodeJSON>
): NodeJSON => ({ type: 'list', attrs, content });
const bullet = { kind: 'bullet' };
const ordered = { kind: 'ordered' };
const task = { kind: 'task', checked: true };
const code = (value: string): NodeJSON => node('codeBlock', { type: 'text', text: value });
const table = (...rows: ReadonlyArray<ReadonlyArray<NodeJSON>>): NodeJSON =>
  node(
    'table',
    ...rows.map((cells) => node('tableRow', ...cells.map((cell) => node('tableCell', cell)))),
  );

const expectSurvives = (doc: DocumentJSON): void => {
  const markdown = toMarkdown.document(doc);
  expect(readMarkdown(markdown), markdown).toEqual(meaningOf(doc));
};

describe('emphasis', () => {
  it.each<[string, ReadonlyArray<NodeJSON>]>([
    ['a trailing space inside bold', [text('Hello ', 'bold'), text('world')]],
    ['a leading space inside italic', [text('a'), text(' b', 'italic')]],
    ['punctuation inside, letters outside', [text('foo'), text('(bar)', 'italic'), text('baz')]],
    ['a mark over runs that differ', [text('Hello ', 'bold'), text('world', 'bold', 'italic')]],
    ['no space between those runs', [text('a', 'bold'), text('b', 'bold', 'italic')]],
    ['one mark ending as another starts', [text('a', 'bold'), text('b', 'italic')]],
    ['marks that overlap', [text('a', 'bold'), text('b', 'bold', 'italic'), text('c', 'italic')]],
    ['only a space', [text('a'), text(' ', 'bold'), text('b')]],
    ['a break inside', [text('a', 'bold'), { ...hardBreak, marks: [{ type: 'bold' }] }, text('b')]],
    ['strike beside a tilde', [text('~'), text('a', 'strike'), text('~')]],
    [
      'a link over runs that differ',
      [text('a ', link('https://a.example')), text('b', 'bold', link('https://a.example'))],
    ],
    ['a symbol beside a letter', [text('5'), text('€', 'bold'), text('each')]],
  ])('keeps %s', (_label, content) => {
    expectSurvives(block(para(...content)));
  });
});

describe('text', () => {
  it.each([
    'AT&amp;T &copy; &#35;',
    '    four spaces',
    '\ta tab',
    ' one space',
    '1. not a list',
    '1) not a list',
    '+ not a list',
    '=== not a heading',
    '<script>alert(1)</script>',
    '| not | a table |',
    '~~~',
    '[a]: https://a.example',
    'https://example.com/a_b_c',
    'www.example.com',
    'someone@example.com',
  ])('keeps %j', (value) => {
    expectSurvives(block(para(text('before')), para(text(value))));
  });
});

describe('code spans', () => {
  it.each([' y ', ' ', '`', '``a', 'a`b``c', '` <img src=x onerror=alert(1)> `b'])(
    'keeps %j, whole and alone',
    (value) => {
      expectSurvives(block(para(text('x '), text(value, 'code'), text(' y'))));
    },
  );

  it('keeps two linked differently apart, and two alike together', () => {
    expectSurvives(
      block(
        para(
          text('a', 'code'),
          text('`b', 'code', 'bold'),
          text('c', 'code', link('https://a.example')),
        ),
      ),
    );
  });
});

describe('links and images', () => {
  // The auditor's payloads: each closes the destination early when written raw.
  it.each([
    'https://ok.example/a) <img src=x onerror=alert(1)> (',
    'https://ok.example/) [click](javascript:alert(1)',
    'https://ok.example/\n\n<script>alert(1)</script>',
    'https://ok.example/a\\',
    '/a b',
    '#a)<b>',
  ])('cannot be ended early by %j', (href) => {
    const read = readMarkdown(
      toMarkdown.document(
        block(para(text('t', link(href))), { type: 'image', attrs: { src: href } }),
      ),
    );
    const base = 'https://base.example';
    expect(read).toEqual([
      { type: 'paragraph', runs: [{ text: 't', marks: expect.stringMatching(/^link:/) }] },
      { type: 'image', src: expect.any(String) },
    ]);
    const [paragraph, image] = read;
    if (paragraph?.type !== 'paragraph' || image?.type !== 'image') return;
    const readHref = paragraph.runs[0]?.marks.slice('link:'.length) ?? '';
    // The reader encodes brackets and backslashes, which a URL parser does not.
    const canonical = (url: string): string =>
      decodeURIComponent(new URL(url, base).href).replace(/\\/g, '/');
    expect(canonical(readHref)).toBe(canonical(href));
    expect(canonical(image.src)).toBe(canonical(href));
  });

  it.each(['https://a.example/?a=1&copy;=2', 'https://a.example/a_(b)_c', 'mailto:a@b.example'])(
    'keeps %j',
    (href) => {
      expectSurvives(block(para(text('t', link(href)))));
    },
  );
});

describe('lists', () => {
  it.each<[string, ReadonlyArray<NodeJSON>]>([
    [
      'a bullet under an ordered item',
      [item(ordered, para(text('parent')), item(bullet, para(text('child'))))],
    ],
    [
      'a bullet under a two-digit item',
      [item({ kind: 'ordered', order: 10 }, para(text('ten')), item(bullet, para(text('child'))))],
    ],
    [
      'an ordered list under a paragraph that does not start at one',
      [item(bullet, para(text('a')), item({ kind: 'ordered', order: 4 }, para(text('b'))))],
    ],
    ['a second paragraph in a task', [item(task, para(text('first')), para(text('second')))]],
    ['a task that starts with a code block', [item(task, code('a\n\n  b'))]],
    ['a task with no text', [item(task, para()), item(task, para(text('b')))]],
    [
      'a bullet list, then an ordered one',
      [
        item(bullet, para(text('a'))),
        item(ordered, para(text('b'))),
        item(ordered, para(text('c'))),
        item(bullet, para(text('d'))),
      ],
    ],
    [
      'a paragraph after a nested list',
      [item(bullet, para(text('one')), item(bullet, para(text('nested'))), para(text('after')))],
    ],
    [
      'two nested lists either side of a paragraph',
      [item(bullet, item(bullet, para(text('a'))), para(text('b')), item(bullet, para(text('c'))))],
    ],
    ['a rule in an item', [item(bullet, { type: 'horizontalRule' }, para(text('a')))]],
  ])('keeps %s', (_label, content) => {
    expectSurvives(block(...content));
  });
});

describe('hard breaks', () => {
  it.each<[string, ReadonlyArray<NodeJSON>]>([
    ['in a heading', [heading(2, text('a'), hardBreak, text('b')), para(text('c'))]],
    ['at the end of a paragraph', [para(text('a'), hardBreak), para(text('b'))]],
    ['in a table cell', [table([para(text('a|b'), hardBreak, text('c|', 'code'))])]],
    ['before a line of =', [para(text('title'), hardBreak, text('==='))]],
    ['before leading spaces', [para(text('a'), hardBreak, text('  b'))]],
  ])('mean what they can %s', (_label, content) => {
    expectSurvives(block(...content));
  });

  it('end a code block line however it was written', () => {
    expect(readMarkdown(toMarkdown.document(block(node('blockquote', code('a\rb\r\nc')))))).toEqual(
      [{ type: 'quote', blocks: [{ type: 'code', text: 'a\nb\nc' }] }],
    );
  });
});

// ── Generated documents ───────────────────────────────────────────────

const FRAGMENTS = [
  'a',
  'b',
  'é',
  '1',
  ' ',
  '  ',
  '\t',
  '*',
  '**',
  '_',
  '`',
  '``',
  '~',
  '~~',
  '|',
  '\\',
  '&amp;',
  '<b>',
  '(',
  ')',
  '[',
  ']',
  '!',
  '#',
  '1.',
  '-',
  '=',
  '+',
  '.',
  'https://',
  '“',
  '€',
  '>',
] as const;
const MARKS = ['bold', 'italic', 'strike', 'code', 'link'] as const;

const AnyText = Schema.Array(Schema.Literals(FRAGMENTS)).check(
  Schema.isMinLength(1),
  Schema.isMaxLength(3),
);
const AnyInline = Schema.Struct({
  isBreak: Schema.Literals([true, false, false, false, false]),
  text: AnyText,
  marks: Schema.Array(Schema.Literals(MARKS)).check(Schema.isMaxLength(3)),
});
const AnyRuns = Schema.Array(AnyInline).check(Schema.isMinLength(1), Schema.isMaxLength(5));

const inlineOf = ({ isBreak, text: fragments, marks: names }: typeof AnyInline.Type): NodeJSON => {
  const marks = Array.dedupe(names).map((name) =>
    name === 'link' ? link('https://a.example/(b)') : { type: name },
  );
  return isBreak ? { ...hardBreak, marks } : { type: 'text', text: fragments.join(''), marks };
};
const runsOf = (runs: typeof AnyRuns.Type): ReadonlyArray<NodeJSON> => runs.map(inlineOf);

const AnyLeafBlock = Schema.Struct({
  type: Schema.Literals(['heading', 'code', 'rule', 'table', 'paragraph', 'paragraph']),
  runs: AnyRuns,
  more: AnyRuns,
});

const leafOf = ({ type, runs, more }: typeof AnyLeafBlock.Type): NodeJSON =>
  Match.value(type).pipe(
    Match.when('heading', () => heading(2, ...runsOf(runs))),
    // One line, because micromark's HTML drops a code block's line endings in a
    // tight list.
    Match.when('code', () => code(`${runs.map((run) => run.text.join('')).join('')}a`)),
    Match.when('rule', (): NodeJSON => ({ type: 'horizontalRule' })),
    Match.when('table', () => {
      const [left, right] = [para(...runsOf(runs)), para(...runsOf(more))];
      return table([left, right], [right, left]);
    }),
    Match.when('paragraph', () => para(...runsOf(runs))),
    Match.exhaustive,
  );

const CONTAINERS = ['quote', 'bullet', 'ordered', 'task', 'none'] as const;
const containerOf = (
  kind: (typeof CONTAINERS)[number],
  blocks: ReadonlyArray<NodeJSON>,
): ReadonlyArray<NodeJSON> => {
  if (kind === 'none') return blocks;
  return [kind === 'quote' ? node('blockquote', ...blocks) : item({ kind }, ...blocks)];
};

/** Blocks in containers, three deep: each level wraps what the one inside it made. */
const AnyLeaves = Schema.Array(AnyLeafBlock).check(Schema.isMinLength(1), Schema.isMaxLength(3));
const AnyInner = Schema.Array(
  Schema.Struct({ kind: Schema.Literals(CONTAINERS), blocks: AnyLeaves }),
).check(Schema.isMinLength(1), Schema.isMaxLength(3));
const AnyMiddle = Schema.Array(
  Schema.Struct({ kind: Schema.Literals(CONTAINERS), blocks: AnyInner }),
).check(Schema.isMinLength(1), Schema.isMaxLength(3));
const AnyOuter = Schema.Array(
  Schema.Struct({ kind: Schema.Literals(CONTAINERS), blocks: AnyMiddle }),
).check(Schema.isMinLength(1), Schema.isMaxLength(3));

const innerOf = (inner: typeof AnyInner.Type): ReadonlyArray<NodeJSON> =>
  inner.flatMap(({ kind, blocks }) => containerOf(kind, blocks.map(leafOf)));
const middleOf = (middle: typeof AnyMiddle.Type): ReadonlyArray<NodeJSON> =>
  middle.flatMap(({ kind, blocks }) => containerOf(kind, innerOf(blocks)));
const outerOf = (outer: typeof AnyOuter.Type): ReadonlyArray<NodeJSON> =>
  outer.flatMap(({ kind, blocks }) => containerOf(kind, middleOf(blocks)));

describe('any document', () => {
  it.prop(
    'keeps its inline content',
    [AnyRuns],
    ([runs]) => {
      expectSurvives(block(para(text('before')), para(...runsOf(runs))));
    },
    {
      arbitrary: { runs: 500, seed: 1 },
    },
  );

  it.prop(
    'keeps its structure',
    [AnyOuter],
    ([outer]) => {
      expectSurvives(block(...outerOf(outer)));
    },
    {
      arbitrary: { runs: 300, seed: 1 },
    },
  );
});
