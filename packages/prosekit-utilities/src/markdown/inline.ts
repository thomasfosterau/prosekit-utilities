/**
 * Inline Markdown: a run of text nodes and inline atoms as one line of
 * delimiters and text.
 *
 * ProseMirror stores marks per text node, while Markdown stores them as
 * delimiters around a span, and a reader honours a delimiter only next to the
 * right characters (CommonMark's "flanking" rules). So the run is first
 * flattened into pieces, each mark opening and closing once over the longest
 * span that carries it, and the delimiters are then checked against their
 * neighbours. Written as plain loops: it runs per text node per request.
 *
 * @module
 */

import * as Equal from 'effect/Equal';
import type { MarkJSON } from '../json.ts';

/** How an emphasis mark is written: its delimiter, or the HTML element where no delimiter works. */
export interface Emphasis {
  readonly delimiter: '*' | '**' | '~~';
  readonly element: 'em' | 'strong' | 'del';
}

/** How one mark on a leaf is rendered. */
export type MarkRendering =
  | { readonly kind: 'emphasis'; readonly emphasis: Emphasis }
  /** Literal text on both sides, such as a link's `[` and `](…)`. */
  | { readonly kind: 'bracket'; readonly open: string; readonly close: string }
  /** An application's serialiser, handed the finished text. */
  | { readonly kind: 'wrap'; readonly wrap: (text: string) => string };

/** A mark still to be rendered. `rank` breaks ties: the lower rank goes outside. */
export interface PendingMark {
  readonly mark: MarkJSON;
  readonly rank: number;
  readonly rendering: MarkRendering;
}

/** One text node or inline atom: its Markdown, and the marks around it. */
export interface Leaf {
  readonly kind: 'text' | 'break';
  readonly text: string;
  readonly marks: ReadonlyArray<PendingMark>;
}

/** One emphasis span. `html` is set once its delimiters turn out not to work. */
interface Span {
  readonly emphasis: Emphasis;
  html: boolean;
}

/**
 * `space` is whitespace at the edge of a text node; `break` a hard break.
 * Both are whitespace to a delimiter, so both move outside a span's edges.
 */
type Piece =
  | { readonly kind: 'text' | 'space' | 'break'; readonly text: string }
  | { readonly kind: 'open' | 'close'; readonly span: Span };

const sameMark = (left: MarkJSON, right: MarkJSON): boolean =>
  left === right || (left.type === right.type && Equal.equals(left.attrs, right.attrs));

const isDelimiter = (piece: Piece): piece is Extract<Piece, { readonly span: Span }> =>
  piece.kind === 'open' || piece.kind === 'close';

const isWhitespace = (piece: Piece): boolean => piece.kind === 'space' || piece.kind === 'break';

// ---------------------------------------------------------------------------
// Flattening
// ---------------------------------------------------------------------------

/** Appends whitespace, moving it in front of any span that has only just opened. */
const pushWhitespace = (pieces: Array<Piece>, whitespace: ReadonlyArray<Piece>): void => {
  let at = pieces.length;
  while (at > 0 && pieces[at - 1]?.kind === 'open') at -= 1;
  pieces.splice(at, 0, ...whitespace);
};

/** Closes a span before its trailing whitespace, or drops it when nothing is left inside. */
const closeSpan = (pieces: Array<Piece>, span: Span): void => {
  let end = pieces.length;
  for (let last = pieces[end - 1]; last !== undefined && isWhitespace(last); last = pieces[end - 1])
    end -= 1;
  const trailing = pieces.splice(end);
  const last = pieces.at(-1);
  if (last?.kind === 'open' && last.span === span) pieces.pop();
  else pieces.push({ kind: 'close', span });
  pushWhitespace(pieces, trailing);
};

const pushLeaf = (pieces: Array<Piece>, leaf: Leaf): void => {
  if (leaf.kind === 'break') {
    pushWhitespace(pieces, [{ kind: 'break', text: leaf.text }]);
    return;
  }
  const core = leaf.text.trim();
  if (core === '') {
    if (leaf.text !== '') pushWhitespace(pieces, [{ kind: 'space', text: leaf.text }]);
    return;
  }
  const start = leaf.text.indexOf(core);
  const end = start + core.length;
  if (start > 0) pushWhitespace(pieces, [{ kind: 'space', text: leaf.text.slice(0, start) }]);
  pieces.push({ kind: 'text', text: core });
  if (end < leaf.text.length) pieces.push({ kind: 'space', text: leaf.text.slice(end) });
};

/** The mark on `leaves[from]` that spans the most leaves, and where its span ends. */
const longestMark = (
  leaves: ReadonlyArray<Leaf>,
  from: number,
): { readonly pending: PendingMark; readonly end: number } | undefined => {
  let longest: { readonly pending: PendingMark; readonly end: number } | undefined;
  for (const pending of leaves[from]?.marks ?? []) {
    let end = from + 1;
    while (leaves[end]?.marks.some(({ mark }) => sameMark(mark, pending.mark)) === true) end += 1;
    if (
      longest === undefined ||
      end > longest.end ||
      (end === longest.end && pending.rank < longest.pending.rank)
    )
      longest = { pending, end };
  }
  return longest;
};

const pushLeaves = (pieces: Array<Piece>, leaves: ReadonlyArray<Leaf>): void => {
  let at = 0;
  for (let leaf = leaves[at]; leaf !== undefined; leaf = leaves[at]) {
    const longest = longestMark(leaves, at);
    if (longest === undefined) {
      pushLeaf(pieces, leaf);
      at += 1;
      continue;
    }
    const { pending, end } = longest;
    const inner = leaves.slice(at, end).map(({ kind, text, marks }) => ({
      kind,
      text,
      marks: marks.filter(({ mark }) => !sameMark(mark, pending.mark)),
    }));
    pushMarked(pieces, inner, pending.rendering);
    at = end;
  }
};

const pushMarked = (
  pieces: Array<Piece>,
  inner: ReadonlyArray<Leaf>,
  rendering: MarkRendering,
): void => {
  if (rendering.kind === 'emphasis') {
    const span: Span = { emphasis: rendering.emphasis, html: false };
    pieces.push({ kind: 'open', span });
    pushLeaves(pieces, inner);
    closeSpan(pieces, span);
    return;
  }
  if (rendering.kind === 'wrap') {
    // What the application puts around the text is unknown, so assume the
    // neighbour that most restricts a delimiter: a letter.
    const text = rendering.wrap(renderPieces(flatten(inner), 'a'));
    if (text !== '') pieces.push({ kind: 'text', text });
    return;
  }
  const label = flatten(inner);
  // A link over nothing but whitespace is one nobody can see or follow.
  if (label.every(isWhitespace)) {
    pushWhitespace(pieces, label);
    return;
  }
  pieces.push({ kind: 'text', text: rendering.open }, ...label);
  pieces.push({ kind: 'text', text: rendering.close });
};

const flatten = (leaves: ReadonlyArray<Leaf>): Array<Piece> => {
  const pieces: Array<Piece> = [];
  pushLeaves(pieces, leaves);
  return pieces;
};

// ---------------------------------------------------------------------------
// Delimiters
// ---------------------------------------------------------------------------

const pieceText = (piece: Piece): string => {
  if (!isDelimiter(piece)) return piece.text;
  const { emphasis, html } = piece.span;
  if (!html) return emphasis.delimiter;
  return piece.kind === 'open' ? `<${emphasis.element}>` : `</${emphasis.element}>`;
};

// CommonMark 0.31 counts non-ASCII symbols as punctuation and earlier versions
// do not, so each test takes the reading that is stricter where it is used.
const STARTS_WITH_PUNCTUATION = /^[\p{P}\p{S}]/u;
const ENDS_WITH_PUNCTUATION = /[\p{P}\p{S}]$/u;
const STARTS_WITH_BOUNDARY = /^(?:$|[\s\p{P}$+<=>^`|~])/u;
const ENDS_WITH_BOUNDARY = /(?:^|[\s\p{P}$+<=>^`|~])$/u;

/** A delimiter character, when the piece is a delimiter still written as one. */
const delimiterCharacter = (piece: Piece | undefined): string | undefined =>
  piece !== undefined && isDelimiter(piece) && !piece.span.html
    ? piece.span.emphasis.delimiter.slice(0, 1)
    : undefined;

/**
 * The span to write as HTML so the delimiter run `pieces[from, to)` reads as
 * intended, or `undefined` when it already does.
 *
 * Adjacent delimiters of one character are a single run to a reader. A run
 * that both closes and opens is ambiguous, an opening run must be
 * left-flanking and a closing run right-flanking. The outermost span gives
 * way first, since its element then separates the rest from the text.
 */
const unreadableSpan = (
  pieces: ReadonlyArray<Piece>,
  from: number,
  to: number,
  edge: string,
): Span | undefined => {
  const first = pieces[from];
  const last = pieces[to - 1];
  if (first === undefined || last === undefined || !isDelimiter(first) || !isDelimiter(last))
    return undefined;
  if (first.kind !== last.kind) return last.span;
  const beforePiece = pieces[from - 1];
  const afterPiece = pieces[to];
  const before = beforePiece === undefined ? edge : pieceText(beforePiece);
  const after = afterPiece === undefined ? edge : pieceText(afterPiece);
  if (first.kind === 'open')
    return STARTS_WITH_PUNCTUATION.test(after) && !ENDS_WITH_BOUNDARY.test(before)
      ? first.span
      : undefined;
  return ENDS_WITH_PUNCTUATION.test(before) && !STARTS_WITH_BOUNDARY.test(after)
    ? last.span
    : undefined;
};

/** Where each span opens, for `replaceUnreadable` to go back to. */
const openingsOf = (pieces: ReadonlyArray<Piece>): ReadonlyMap<Span, number> => {
  const openings = new Map<Span, number>();
  pieces.forEach((piece, at) => {
    if (piece.kind === 'open') openings.set(piece.span, at);
  });
  return openings;
};

/**
 * Writes every unreadable span as HTML.
 *
 * Changing a span changes the runs beside its two ends, so the scan goes back
 * to the start of the run before its opening rather than to the first piece.
 */
const replaceUnreadable = (pieces: ReadonlyArray<Piece>, edge: string): void => {
  const openings = openingsOf(pieces);
  let from = 0;
  while (from < pieces.length) {
    const character = delimiterCharacter(pieces[from]);
    let to = from + 1;
    if (character !== undefined) {
      while (delimiterCharacter(pieces[to]) === character) to += 1;
      const span = unreadableSpan(pieces, from, to, edge);
      if (span !== undefined) {
        span.html = true;
        to = Math.min(from, openings.get(span) ?? 0);
        while (to > 0 && delimiterCharacter(pieces[to - 1]) !== undefined) to -= 1;
      }
    }
    from = to;
  }
};

/** A line of `=` after a hard break, which would make a heading of the line above. */
const UNDERLINE = /\n(?==+[ \t]*(?:$|\\\n))/g;

/** `edge` stands for the unseen text on either side; `''` is a line's own edge. */
const renderPieces = (pieces: ReadonlyArray<Piece>, edge: string): string => {
  replaceUnreadable(pieces, edge);
  let out = '';
  let afterBreak = false;
  for (const piece of pieces) {
    const text = pieceText(piece);
    out += afterBreak ? lineStart(text) : text;
    afterBreak = piece.kind === 'break';
  }
  return out.replace(UNDERLINE, '\n\\');
};

// ---------------------------------------------------------------------------
// Lines
// ---------------------------------------------------------------------------

/**
 * Text at the start of a line, kept literal: a leading space or tab would be
 * stripped or, at four columns, open a code block.
 */
export const lineStart = (text: string): string => {
  if (text.startsWith(' ')) return `&#32;${text.slice(1)}`;
  return text.startsWith('\t') ? `&#9;${text.slice(1)}` : text;
};

/**
 * Rendered Markdown with its line breaks as spaces and nothing at its edges,
 * for a form that is one line long. Whitespace that `lineStart` kept literal
 * goes with the break it followed.
 */
export const singleLine = (markdown: string): string =>
  markdown
    .replace(/(\\*)\n(?:&#(?:32|9);|\s)*/g, (_match, backslashes: string) =>
      backslashes.length % 2 === 1 ? `${backslashes.slice(1)} ` : `${backslashes} `,
    )
    .replace(/^(?:&#(?:32|9);|\s)+/, '')
    .trimEnd();

/** One run of leaves as Markdown. A hard break at the end is dropped: it breaks nothing. */
export const renderLeaves = (leaves: ReadonlyArray<Leaf>): string => {
  const pieces = flatten(leaves);
  let end = pieces.length;
  let last = pieces[end - 1];
  while (last !== undefined && isWhitespace(last)) {
    end -= 1;
    if (last.kind === 'break') pieces.length = end;
    last = pieces[end - 1];
  }
  return renderPieces(pieces, '');
};
