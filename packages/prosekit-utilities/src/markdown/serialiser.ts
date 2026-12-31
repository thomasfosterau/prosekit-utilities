/**
 * The Markdown serialiser engine: the dispatch, the mark ladder and the
 * prosemirror-flat-list run model that every stock and application node
 * serialiser plugs into.
 *
 * Walks the ProseMirror document JSON tree directly (no DOM) and emits
 * clean, CommonMark-flavoured Markdown — the representation an agent-facing
 * `Accept: text/markdown` surface serves. A pure, dependency-free tree-walk,
 * so it runs on a Worker without a DOM shim, unlike the HTML serialiser in
 * the ProseKit entry point.
 *
 * Security: link `href`s and image `src`s go through the same `isSafeHref`
 * allow-list the HTML serialiser uses; an unsafe `href` degrades to plain
 * link text, never an executable URI.
 *
 * @module
 */

import * as Array from 'effect/Array';
import * as Equal from 'effect/Equal';
import * as Option from 'effect/Option';
import * as Predicate from 'effect/Predicate';
import * as Record from 'effect/Record';
import * as Result from 'effect/Result';
import * as String from 'effect/String';
import type { DocumentJSON, MarkJSON, NodeJSON } from '../json.ts';
import { codeSpan, escapeMarkdown } from './escape.ts';
import {
  type Leaf,
  type MarkRendering,
  type PendingMark,
  renderLeaves,
  singleLine,
} from './inline.ts';
import {
  type StockMark,
  childrenOf,
  inlineBlock,
  stockBlocks,
  stockInlines,
  stockMarks,
} from './stock.ts';

// ---------------------------------------------------------------------------
// The plug-in shapes
// ---------------------------------------------------------------------------

/**
 * What a node serialiser is handed alongside its node: the two recursive
 * passes and the escaping function, so an application's serialiser renders
 * its children exactly as the stock ones do.
 */
export interface MarkdownContext {
  /** Serialise a run of inline nodes (text with marks, hard breaks, atoms). */
  readonly serialiseInline: (nodes: ReadonlyArray<NodeJSON>) => string;
  /** Serialise a run of block nodes, grouping consecutive list siblings. */
  readonly serialiseBlocks: (nodes: ReadonlyArray<NodeJSON>) => string;
  /** Backslash-escape CommonMark metacharacters in literal text. */
  readonly escape: (text: string) => string;
}

/** Renders one block node. Returns `''` to drop the block entirely. */
export type BlockSerialiser = (node: NodeJSON, context: MarkdownContext) => string;

/** Renders one non-text inline node. Returns `''` to contribute nothing. */
export type InlineSerialiser = (node: NodeJSON, context: MarkdownContext) => string;

/** Wraps already-rendered text in one mark's Markdown syntax. */
export type MarkSerialiser = (text: string, mark: MarkJSON) => string;

/** A configured serialiser: one entry point per document kind. */
export interface MarkdownSerialiser {
  /** A block document → multi-line Markdown, trimmed. */
  readonly document: (doc: NodeJSON | DocumentJSON) => string;
  /** An inline document → a single line of Markdown, trimmed. */
  readonly inline: (doc: NodeJSON | DocumentJSON) => string;
}

// ---------------------------------------------------------------------------
// Ordering constants
// ---------------------------------------------------------------------------

/**
 * Which mark goes outside when two cover exactly the same text, outermost
 * first; an application's own marks go between the link and these.
 *
 * Fixed rather than document order, because a text run's `marks` array is in
 * whatever order the editor happened to add them and `***~~x~~***` must come
 * out the same way every time.
 */
const EMPHASIS_ORDER: ReadonlyArray<string> = ['bold', 'italic', 'strike'];

/** A mark's place in the tie-break: link, application marks, then emphasis. */
const markRank = (mark: MarkJSON): number =>
  mark.type === 'link' ? 0 : EMPHASIS_ORDER.indexOf(mark.type) + 2;

const codeMarkOf = (node: NodeJSON): MarkJSON | undefined =>
  node.marks?.find((mark) => mark.type === 'code');

/** The largest number CommonMark reads as a list marker: nine digits. */
const LAST_ORDINAL = 999_999_999;

/** The hard break the stock serialiser writes. */
const HARD_BREAK = stockInlines.hardBreak;

/**
 * The serialiser registered for a type name: the application's own entry if
 * it has one, the stock entry otherwise — the application's map merged over
 * the stock one. An own-property lookup, because the name comes from the
 * document and may be `constructor`.
 */
const serialiserLookup =
  <A>(stock: Readonly<Record<string, A>>, overrides: Readonly<Record<string, A>>) =>
  (type: string): Option.Option<A> =>
    Option.orElse(Record.get(overrides, type), () => Record.get(stock, type));

/** The stock marks, open to any mark name a document may carry. */
const STOCK_MARKS: Readonly<Record<string, StockMark>> = stockMarks;

const isOrdered = (item: NodeJSON): boolean => item.attrs?.kind === 'ordered';

/** An ordered item's marker, from its own `order` and its place in the list. */
const orderedMarker = (item: NodeJSON, index: number): string => {
  const order = item.attrs?.order;
  const start = Predicate.isNumber(order) && Number.isInteger(order) && order >= 0 ? order : 1;
  return `${Math.min(start + index, LAST_ORDINAL)}.`;
};

/** A task item's checkbox. Bullet and toggle items have none (Markdown has no toggle). */
const checkboxOf = (item: NodeJSON): string => {
  if (item.attrs?.kind !== 'task') return '';
  return item.attrs.checked === true ? '[x]' : '[ ]';
};

/**
 * Whether two siblings belong to one Markdown list. Bullet, task and toggle
 * items all share the `-` marker; an ordered item starts a list of its own.
 */
const sameList = (left: NodeJSON, right: NodeJSON): boolean =>
  left.type === 'list' && right.type === 'list' && isOrdered(left) === isOrdered(right);

const sameMarks = (left: ReadonlyArray<PendingMark>, right: ReadonlyArray<PendingMark>): boolean =>
  left.length === right.length &&
  left.every(({ mark }, index) => Equal.equals(mark, right[index]?.mark));

/**
 * A list that may follow a paragraph without a blank line between them: one
 * that starts at 1, with something other than more markers on its first line.
 */
const INTERRUPTS_A_PARAGRAPH = /^(?:-|1\.) (?=\S)(?!(?:(?:-|\d+\.) ?)+(?:\n|$))/;

/** A first line of dashes, which joins the `- ` marker before it into a rule. */
const ONLY_DASHES = /^-[- ]*(?:\n|$)/;

/** A bullet item's body beside its marker, or on the next line where the two would read as one. */
const besideBullet = (body: string, indent: string): string => {
  const distinct = body.replace(/^---(?=\n|$)/, '***');
  return ONLY_DASHES.test(distinct) ? `\n${indent}${distinct}` : ` ${distinct}`;
};

/** A block's Markdown, or a whole list's, with the type of the node it came from. */
interface RenderedBlock {
  readonly type: string;
  readonly text: string;
}

/** Blocks separated by blank lines, except that a list directly under a paragraph stays tight. */
const joinBlocks = (blocks: ReadonlyArray<RenderedBlock>): string =>
  blocks
    .map(({ type, text }, index) => {
      if (index === 0) return text;
      const tight =
        type === 'list' &&
        blocks[index - 1]?.type === 'paragraph' &&
        INTERRUPTS_A_PARAGRAPH.test(text);
      return `${tight ? '\n' : '\n\n'}${text}`;
    })
    .join('');

// ---------------------------------------------------------------------------
// The engine
// ---------------------------------------------------------------------------

/**
 * Builds a Markdown serialiser.
 *
 * The stock cases — paragraph, heading, blockquote, code block, horizontal
 * rule, image, table, hard break and the five marks with a Markdown form —
 * are built in, along with the flat-list run model and the fallback that
 * emits an unknown node's inline text rather than dropping it. `blocks`,
 * `inlines` and `marks` are merged **over** the stock maps, so an
 * application adds its own nodes (and may replace a stock one) without
 * restating any of this:
 *
 * ```ts
 * const toMarkdown = createMarkdownSerialiser({
 *   inlines: { mention: mentionMarkdown },
 *   blocks: { figure: figureMarkdown },
 * });
 * ```
 *
 * `list` is the one type a `blocks` entry cannot override: consecutive
 * `list` siblings are one list, so the run — not the node — is the unit of
 * serialisation, and that grouping lives here.
 */
export function createMarkdownSerialiser(options?: {
  readonly blocks?: Record<string, BlockSerialiser>;
  readonly inlines?: Record<string, InlineSerialiser>;
  readonly marks?: Record<string, MarkSerialiser>;
}): MarkdownSerialiser {
  const blocks = serialiserLookup(stockBlocks, options?.blocks ?? {});
  const inlines = serialiserLookup(stockInlines, options?.inlines ?? {});
  const markOverrides = options?.marks ?? {};
  const codeOverride = Record.get(markOverrides, 'code');

  /** How a mark is written, or `None` when Markdown has no form for it. */
  const markRendering = (mark: MarkJSON): Option.Option<MarkRendering> => {
    const override = Record.get(markOverrides, mark.type);
    return Option.isSome(override)
      ? Option.some({ kind: 'wrap', wrap: (text) => override.value(text, mark) })
      : Option.flatMap(Record.get(STOCK_MARKS, mark.type), (render) => render(mark));
  };

  /**
   * The marks to render around a leaf. A code span's content is verbatim, so
   * only a link goes around one.
   */
  const pendingMarks = (node: NodeJSON, isCode: boolean): ReadonlyArray<PendingMark> => {
    const pending: Array<PendingMark> = [];
    for (const mark of node.marks ?? []) {
      if (isCode && mark.type !== 'link') continue;
      const rendering = markRendering(mark);
      if (Option.isSome(rendering))
        pending.push({ mark, rank: markRank(mark), rendering: rendering.value });
    }
    return pending;
  };

  /** A code run: an application's `code` serialiser, or a code span. */
  const codeText = (text: string, mark: MarkJSON): string =>
    Option.isSome(codeOverride) ? codeOverride.value(text, mark) : codeSpan(text);

  /** Neighbouring code runs under one link, which as two spans would join fences. */
  const isOneCodeSpan = (left: NodeJSON, right: NodeJSON): boolean =>
    left.type === 'text' &&
    right.type === 'text' &&
    codeMarkOf(left) !== undefined &&
    codeMarkOf(right) !== undefined &&
    sameMarks(pendingMarks(left, true), pendingMarks(right, true));

  /**
   * An inline atom, through its serialiser. One with no serialiser contributes
   * nothing: it is inside a paragraph whose surrounding text must not gain a
   * stray placeholder.
   */
  const atomLeaf = (node: NodeJSON): Leaf => {
    const serialiser = inlines(node.type);
    return {
      kind: Option.contains(serialiser, HARD_BREAK) ? 'break' : 'text',
      text: Option.isSome(serialiser) ? serialiser.value(node, context) : '',
      marks: pendingMarks(node, false),
    };
  };

  const leafOf = (group: Array.NonEmptyReadonlyArray<NodeJSON>): Leaf => {
    const [node] = group;
    if (node.type !== 'text' || !Predicate.isString(node.text)) return atomLeaf(node);
    const code = codeMarkOf(node);
    return code === undefined
      ? { kind: 'text', text: escapeMarkdown(node.text), marks: pendingMarks(node, false) }
      : {
          kind: 'text',
          text: codeText(group.map((run) => run.text ?? '').join(''), code),
          marks: pendingMarks(node, true),
        };
  };

  /** One leaf per text node, code span or inline atom. */
  const leavesOf = (nodes: ReadonlyArray<NodeJSON>): ReadonlyArray<Leaf> =>
    Array.match(nodes, {
      onEmpty: () => [],
      onNonEmpty: (present) => Array.groupWith(present, isOneCodeSpan).map(leafOf),
    });

  /** Serialise a run of inline nodes to a single line-ish string. */
  const serialiseInline = (nodes: ReadonlyArray<NodeJSON>): string => renderLeaves(leavesOf(nodes));

  /**
   * One list item: its marker, then its content in document order, indented to
   * the column the content starts in so that every block stays in the item.
   */
  const serialiseListItem = (item: NodeJSON, index: number): string => {
    const marker = isOrdered(item) ? orderedMarker(item, index) : '-';
    const checkbox = checkboxOf(item);
    const rendered = renderBlocks(childrenOf(item));
    const body = joinBlocks(rendered);
    const indent = ' '.repeat(marker.length + 1);
    const indented = body.replace(/\n(?=[^\n])/g, `\n${indent}`);
    const lead = String.isEmpty(checkbox) ? marker : `${marker} ${checkbox}`;
    if (String.isEmpty(body)) return lead;
    if (isOrdered(item)) return `${lead} ${indented}`;
    if (String.isEmpty(checkbox)) return `${lead}${besideBullet(indented, indent)}`;
    // A checkbox belongs to a paragraph's text, so any other block follows it.
    return `${lead}${rendered[0]?.type === 'paragraph' ? ' ' : `\n\n${indent}`}${indented}`;
  };

  /** Serialise a single block node (no trailing blank line). */
  const serialiseBlock = (node: NodeJSON): string =>
    Option.match(blocks(node.type), {
      onSome: (serialiser) => serialiser(node, context),
      // Unknown / unhandled node: fall back to its inline text so nothing is
      // silently lost.
      onNone: () => inlineBlock(serialiseInline(childrenOf(node))),
    });

  /**
   * Render an array of block nodes, grouping consecutive siblings of one list.
   * Every other block is a group of its own, and one that renders to nothing is
   * dropped.
   *
   * In the prosemirror-flat-list model each `list` node is one item and
   * consecutive siblings form the list; a nested list is a `list` child inside
   * an item's content.
   */
  const renderBlocks = (nodes: ReadonlyArray<NodeJSON>): ReadonlyArray<RenderedBlock> =>
    Array.match(nodes, {
      onEmpty: () => [],
      onNonEmpty: (present) =>
        Array.filterMap(Array.groupWith(present, sameList), (group) => {
          const { type } = group[0];
          const text =
            type === 'list'
              ? Array.map(group, serialiseListItem).join('\n')
              : serialiseBlock(group[0]);
          return String.isNonEmpty(text) ? Result.succeed({ type, text }) : Result.failVoid;
        }),
    });

  const serialiseBlocks = (nodes: ReadonlyArray<NodeJSON>): string =>
    joinBlocks(renderBlocks(nodes));

  const context: MarkdownContext = {
    serialiseInline,
    serialiseBlocks,
    escape: escapeMarkdown,
  };

  return {
    document: (doc) => serialiseBlocks(childrenOf(doc)).trim(),
    inline: (doc) => singleLine(serialiseInline(childrenOf(doc))),
  };
}
