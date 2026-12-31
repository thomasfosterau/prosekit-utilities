/**
 * Reads Markdown back with an independent CommonMark and GFM parser, and
 * reduces both what it read and the document it came from to one comparable
 * form, so a test can assert what the output means rather than how it is
 * spelled.
 */

import * as Array from 'effect/Array';
import * as Match from 'effect/Match';
import * as Order from 'effect/Order';
import * as Predicate from 'effect/Predicate';
import { parseHTML } from 'linkedom';
import { micromark } from 'micromark';
import { gfm, gfmHtml } from 'micromark-extension-gfm';
import type { DocumentJSON, MarkJSON, NodeJSON } from '../src/json.ts';

/** `marks` is sorted and joined with spaces, a link written as `link:href`. */
interface Run {
  readonly text: string;
  readonly marks: string;
}
type Runs = ReadonlyArray<Run>;

type Block =
  | { readonly type: 'paragraph'; readonly runs: Runs }
  | { readonly type: 'heading'; readonly level: number; readonly runs: Runs }
  | { readonly type: 'code'; readonly text: string }
  | { readonly type: 'quote'; readonly blocks: ReadonlyArray<Block> }
  /** A bullet list starts at `-`. */
  | { readonly type: 'list'; readonly start: string; readonly items: ReadonlyArray<Item> }
  | { readonly type: 'image'; readonly src: string }
  | { readonly type: 'rule' }
  | { readonly type: 'table'; readonly rows: ReadonlyArray<ReadonlyArray<Runs>> }
  | { readonly type: 'other'; readonly html: string };

interface Item {
  readonly box: 'none' | 'open' | 'done';
  readonly blocks: ReadonlyArray<Block>;
}

// ── The comparable form ───────────────────────────────────────────────

const isCode = (run: Run): boolean => run.marks.includes('code');

const joinMarks = (marks: ReadonlyArray<string>): string =>
  Array.sort(Array.dedupe(marks), Order.String).join(' ');

/** Joins neighbours with equal marks. */
const joinRuns = (runs: Runs): Runs =>
  Array.match(runs, {
    onEmpty: () => [],
    onNonEmpty: (present) =>
      Array.groupWith(present, (left, right) => left.marks === right.marks).map((group) => ({
        marks: group[0].marks,
        text: group.map(({ text }) => text).join(''),
      })),
  });

/** Applies `edit` to the unmarked run at one end, which is where edge whitespace is. */
const editEdge = (runs: Runs, at: number, edit: (text: string) => string): Runs =>
  runs
    .map((run, index) =>
      index === at && run.marks === '' ? { text: edit(run.text), marks: '' } : run,
    )
    .filter(({ text }) => text !== '');

/**
 * Joins runs with equal marks and drops what Markdown cannot carry: a mark on
 * whitespace, and whitespace or hard breaks at the end of a block.
 */
const normaliseRuns = (runs: Runs): Runs => {
  const joined = joinRuns(
    runs
      .flatMap((run) =>
        isCode(run)
          ? [run]
          : run.text
              .split(/(\s+)/)
              .map((text) => ({ text, marks: text.trim() === '' ? '' : run.marks })),
      )
      .filter(({ text }) => text !== ''),
  );
  return editEdge(joined, joined.length - 1, (text) => text.trimEnd());
};

/** Runs as a heading or table cell holds them: one line, its whitespace collapsed. */
const oneLine = (runs: Runs): Runs =>
  editEdge(
    normaliseRuns(runs).map((run) =>
      isCode(run) ? run : { text: run.text.replace(/\s+/g, ' '), marks: run.marks },
    ),
    0,
    (text) => text.trimStart(),
  );

/** A cell's runs, less any backslash before a pipe in code: GFM may read `\|` as `|` there. */
const cellRuns = (runs: Runs): Runs =>
  oneLine(runs).map((run) =>
    isCode(run) ? { text: run.text.replace(/\\+\|/g, '|'), marks: run.marks } : run,
  );

const isNotBlank = (block: Block): boolean =>
  block.type !== 'paragraph' || Array.isReadonlyArrayNonEmpty(block.runs);

// ── What the reader made of it ────────────────────────────────────────

const isElement = (node: ChildNode): node is Element & ChildNode => node.nodeType === 1;

const markOf = (element: Element): string =>
  Match.value(element.tagName).pipe(
    Match.when('A', () => `link:${element.getAttribute('href') ?? ''}`),
    Match.when('CODE', () => 'code'),
    Match.when('DEL', () => 'strike'),
    Match.when('EM', () => 'italic'),
    Match.when('STRONG', () => 'bold'),
    Match.orElse((tagName) => `<${tagName}>`),
  );

const readRuns = (node: ChildNode, marks: ReadonlyArray<string>): Runs => {
  // A line ending is content only after a break, which reads it as one.
  if (!isElement(node))
    return [{ text: (node.textContent ?? '').replace(/\n/g, ''), marks: joinMarks(marks) }];
  if (node.tagName === 'BR') return [{ text: '\n', marks: joinMarks(marks) }];
  if (node.tagName === 'INPUT') return [];
  return [...node.childNodes].flatMap((child) => readRuns(child, [...marks, markOf(node)]));
};

const readInline = (nodes: ReadonlyArray<ChildNode>): Runs =>
  normaliseRuns(nodes.flatMap((node) => readRuns(node, [])));

const isInline = (node: ChildNode): boolean =>
  !isElement(node) || ['A', 'BR', 'CODE', 'DEL', 'EM', 'INPUT', 'STRONG'].includes(node.tagName);

const readParagraph = (nodes: ReadonlyArray<ChildNode>): Block => {
  const [only, next] = nodes;
  return only !== undefined && isElement(only) && only.tagName === 'IMG' && next === undefined
    ? { type: 'image', src: only.getAttribute('src') ?? '' }
    : { type: 'paragraph', runs: readInline(nodes) };
};

const readItem = (item: Element): Item => {
  const box = item.querySelector(':scope > input, :scope > p > input');
  if (box !== null) {
    // A reader keeps the space between a checkbox and its text.
    const next = box.nextSibling;
    if (next !== null) next.textContent = (next.textContent ?? '').replace(/^ /, '');
    const blocks = readBlocks([...item.childNodes]);
    return { box: box.hasAttribute('checked') ? 'done' : 'open', blocks };
  }
  const blocks = readBlocks([...item.childNodes]);
  const [first, ...rest] = blocks;
  // GFM has no checkbox without text beside it, so that one reads as its brackets.
  const brackets = first?.type === 'paragraph' ? (first.runs[0]?.text ?? '') : '';
  if (brackets === '[ ]') return { box: 'open', blocks: rest };
  return brackets === '[x]' ? { box: 'done', blocks: rest } : { box: 'none', blocks };
};

const readBlock = (element: Element): Block => {
  const children = [...element.childNodes];
  return Match.value(element.tagName).pipe(
    Match.when('P', () => readParagraph(children)),
    Match.whenOr('H1', 'H2', 'H3', 'H4', 'H5', 'H6', (tagName): Block => {
      const level = Number(tagName.slice(1));
      return { type: 'heading', level, runs: oneLine(readInline(children)) };
    }),
    Match.when('PRE', (): Block => {
      return { type: 'code', text: (element.textContent ?? '').replace(/\n$/, '') };
    }),
    Match.when('BLOCKQUOTE', (): Block => ({ type: 'quote', blocks: readBlocks(children) })),
    Match.when('HR', (): Block => ({ type: 'rule' })),
    Match.whenOr('UL', 'OL', (tagName): Block => {
      const start = tagName === 'UL' ? '-' : (element.getAttribute('start') ?? '1');
      return { type: 'list', start, items: [...element.children].map(readItem) };
    }),
    Match.when('TABLE', (): Block => {
      const rows = [...element.querySelectorAll('tr')].map((row) =>
        [...row.children].map((cell) => cellRuns(readInline([...cell.childNodes]))),
      );
      return { type: 'table', rows };
    }),
    Match.orElse((): Block => ({ type: 'other', html: element.outerHTML })),
  );
};

/** Blocks, with the bare text of a tight list item as a paragraph. */
const readBlocks = (nodes: ReadonlyArray<ChildNode>): ReadonlyArray<Block> =>
  Array.match(
    nodes.filter((node) => isElement(node) || !/^\n*$/.test(node.textContent ?? '')),
    {
      onEmpty: () => [],
      onNonEmpty: (present) =>
        Array.groupWith(present, (left, right) => isInline(left) && isInline(right))
          .map((group) => {
            const [first] = group;
            return isElement(first) && !isInline(first) ? readBlock(first) : readParagraph(group);
          })
          .filter(isNotBlank),
    },
  );

/** What a CommonMark and GFM reader makes of `markdown`. */
export const readMarkdown = (markdown: string): ReadonlyArray<Block> => {
  const html = micromark(markdown, {
    allowDangerousHtml: true,
    allowDangerousProtocol: true,
    extensions: [gfm()],
    htmlExtensions: [gfmHtml()],
  });
  const { document } = parseHTML(`<!doctype html><html><body>${html}</body></html>`);
  return readBlocks([...document.body.childNodes]);
};

// ── What the document says ────────────────────────────────────────────

const childrenOf = (node: NodeJSON | DocumentJSON): ReadonlyArray<NodeJSON> => node.content ?? [];

const stringAttribute = ({ attrs }: NodeJSON | MarkJSON, name: string): string => {
  const value = attrs?.[name];
  return Predicate.isString(value) ? value : '';
};

const markName = (mark: MarkJSON): string =>
  mark.type === 'link' ? `link:${stringAttribute(mark, 'href')}` : mark.type;

/** A code run carries only a link beside its `code`, and a break carries no `code`. */
const runOf = (node: NodeJSON): Run => {
  const names = (node.marks ?? []).map(markName);
  if (node.type === 'hardBreak') return { text: '\n', marks: '' };
  const kept = names.includes('code')
    ? names.filter((name) => name === 'code' || name.startsWith('link:'))
    : names;
  return { text: node.text ?? '', marks: joinMarks(kept) };
};

const itemOf = (node: NodeJSON): Item => ({
  box: node.attrs?.kind !== 'task' ? 'none' : node.attrs.checked === true ? 'done' : 'open',
  blocks: documentBlocks(childrenOf(node)),
});

const isOrdered = (node: NodeJSON): boolean => node.attrs?.kind === 'ordered';

const listOf = (items: Array.NonEmptyReadonlyArray<NodeJSON>): Block => {
  const order = items[0].attrs?.order;
  const start = Predicate.isNumber(order) ? String(order) : '1';
  return { type: 'list', start: isOrdered(items[0]) ? start : '-', items: items.map(itemOf) };
};

const blockOf = (node: NodeJSON): Block => {
  const children = childrenOf(node);
  return Match.value(node.type).pipe(
    Match.when('paragraph', (): Block => {
      return { type: 'paragraph', runs: normaliseRuns(children.map(runOf)) };
    }),
    Match.when('heading', (): Block => {
      const level = Number(node.attrs?.level);
      return { type: 'heading', level, runs: oneLine(children.map(runOf)) };
    }),
    Match.when('codeBlock', (): Block => {
      return { type: 'code', text: children.map((child) => child.text ?? '').join('') };
    }),
    Match.when('blockquote', (): Block => ({ type: 'quote', blocks: documentBlocks(children) })),
    Match.when('horizontalRule', (): Block => ({ type: 'rule' })),
    Match.when('image', (): Block => ({ type: 'image', src: stringAttribute(node, 'src') })),
    Match.when('table', (): Block => {
      const rows = children.map((row) =>
        childrenOf(row).map((cell) =>
          cellRuns(childrenOf(cell).flatMap((block) => childrenOf(block).map(runOf))),
        ),
      );
      return { type: 'table', rows };
    }),
    Match.orElse((type): Block => ({ type: 'other', html: type })),
  );
};

/** Two lists with only an empty paragraph between them are one list to a reader. */
const documentBlocks = (nodes: ReadonlyArray<NodeJSON>): ReadonlyArray<Block> =>
  Array.match(
    nodes.filter((node) => node.type === 'list' || isNotBlank(blockOf(node))),
    {
      onEmpty: () => [],
      onNonEmpty: (present) =>
        Array.groupWith(
          present,
          (left, right) =>
            left.type === 'list' && right.type === 'list' && isOrdered(left) === isOrdered(right),
        ).map((group) => (group[0].type === 'list' ? listOf(group) : blockOf(group[0]))),
    },
  );

/** What `doc` should read back as. */
export const meaningOf = (doc: DocumentJSON): ReadonlyArray<Block> =>
  documentBlocks(childrenOf(doc));
