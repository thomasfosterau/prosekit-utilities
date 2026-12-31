/**
 * Node and mark allow-lists: the narrowing a write surface applies on top of a
 * document's grammar. A tree walk rather than another schema, because the
 * derived schema is `Schema.suspend`-wrapped and takes no `Schema.check`. Link
 * `href`s are also checked with `isSafeHref` unless a list opts out.
 */

import * as Effect from 'effect/Effect';
import * as HashSet from 'effect/HashSet';
import * as Option from 'effect/Option';
import * as Predicate from 'effect/Predicate';
import * as Schema from 'effect/Schema';
import type * as SchemaAST from 'effect/SchemaAST';
import { isSafeHref } from './url-safety.ts';

// ---------------------------------------------------------------------------
// The allow-list itself
// ---------------------------------------------------------------------------

/**
 * One surface's vocabulary: the node and mark type names it admits, whether
 * link `href`s are scheme-checked, and the name used in violation messages.
 *
 * `label` reads as a noun phrase in `node type "x" is not permitted in
 * <label>` — "a comment", "an article section".
 */
export interface AllowList {
  readonly label: string;
  readonly nodes: HashSet.HashSet<string>;
  readonly marks: HashSet.HashSet<string>;
  readonly checkLinkHref: boolean;
}

/**
 * Builds an {@link AllowList} from any iterables of node and mark type
 * names — an array literal, a `Set`, another list's `HashSet`.
 *
 * `checkLinkHref` defaults to `true`: an allow-list that admits the `link`
 * mark is opting into untrusted URLs, and the scheme check is the cheap half
 * of that. Pass `false` only where something else already decides.
 */
export const defineAllowList = (options: {
  readonly label: string;
  readonly nodes: Iterable<string>;
  readonly marks: Iterable<string>;
  readonly checkLinkHref?: boolean;
}): AllowList => ({
  label: options.label,
  nodes: HashSet.fromIterable(options.nodes),
  marks: HashSet.fromIterable(options.marks),
  checkLinkHref: options.checkLinkHref ?? true,
});

// ---------------------------------------------------------------------------
// The violation
// ---------------------------------------------------------------------------

/**
 * The first thing an allow-list walk found outside its vocabulary, as data
 * rather than as a bare string.
 *
 * `kind` says which of the three checks failed and `typeName` says what tripped
 * it (the offending node or mark type), so a caller can map a violation onto
 * its own error envelope without re-parsing `message`. `message` carries the
 * human-readable form both source applications emitted, unchanged, because
 * it is what an API returns to the author.
 */
export class DocumentViolation
  extends /* @__PURE__ */ Schema.TaggedError<
    DocumentViolation,
    { readonly brand: unique symbol }
  >()('DocumentViolation', {
    label: Schema.String,
    kind: /* @__PURE__ */ Schema.Literals(['node', 'mark', 'href']),
    typeName: Schema.String,
    message: Schema.String,
  }) {}

/**
 * A document as the walk needs to see it: anything whose `content` is an
 * array, whatever the element type. A document envelope's `content` is
 * `ReadonlyArray<Json>` at the schema level — a `null` entry gets past the
 * structural check — so the walk below never assumes an entry is an object.
 */
interface WithContent {
  readonly content: ReadonlyArray<WalkEntry>;
}

/**
 * One entry the walk visits: any JSON value. `NodeJSON` and `MarkJSON` are
 * JSON values, and so is whatever a structural check let through in their
 * place.
 */
type WalkEntry = Schema.Json;

/** Whether a JSON value is an object (not an array, not `null`). */
const isJsonObject = (value: Schema.Json): value is Schema.JsonObject =>
  Predicate.isObject(value) && !Array.isArray(value);

/** Whether a JSON value is an array. */
const isJsonArray = (value: Schema.Json): value is Schema.JsonArray => Array.isArray(value);

/** A node's `marks` or `content`, when it carries an array there. */
const entriesOf = (node: WalkEntry, key: 'marks' | 'content'): ReadonlyArray<WalkEntry> => {
  if (!isJsonObject(node)) return [];
  const value = node[key];
  return value !== undefined && isJsonArray(value) ? value : [];
};

/**
 * A node's or mark's `type`, or `''` for anything that is not one at all.
 *
 * `''` is in no vocabulary, so a `null`, a stray string or a node missing
 * its `type` reports as a violation rather than throwing halfway through the
 * walk. The walk runs on values a structural check has only proved to be
 * JSON, so that case is reachable.
 */
const typeNameOf = (value: WalkEntry): string =>
  isJsonObject(value) && Predicate.isString(value['type']) ? value['type'] : '';

const nodeViolationOf = (allowList: AllowList, type: string): DocumentViolation =>
  new DocumentViolation({
    label: allowList.label,
    kind: 'node',
    typeName: type,
    message: `node type "${type}" is not permitted in ${allowList.label}`,
  });

const markViolationOf = (allowList: AllowList, type: string): DocumentViolation =>
  new DocumentViolation({
    label: allowList.label,
    kind: 'mark',
    typeName: type,
    message: `mark type "${type}" is not permitted in ${allowList.label}`,
  });

const hrefViolationOf = (allowList: AllowList): DocumentViolation =>
  new DocumentViolation({
    label: allowList.label,
    kind: 'href',
    typeName: 'link',
    message: `link href is not a permitted URL scheme`,
  });

// ---------------------------------------------------------------------------
// The walk
// ---------------------------------------------------------------------------

/** A mark's string `attrs.href`, or `''`, which is no safe URL. */
const hrefOf = (mark: WalkEntry): string => {
  const attrs = isJsonObject(mark) ? mark['attrs'] : undefined;
  if (attrs === undefined || !isJsonObject(attrs)) return '';
  return Predicate.isString(attrs['href']) ? attrs['href'] : '';
};

/** An allow-list's vocabulary as native sets, which the walk looks up per node and per mark. */
interface Vocabulary {
  readonly nodes: ReadonlySet<string>;
  readonly marks: ReadonlySet<string>;
}

const vocabularies = /* @__PURE__ */ new WeakMap<AllowList, Vocabulary>();

const vocabularyOf = (allowList: AllowList): Vocabulary => {
  const known = vocabularies.get(allowList);
  if (known !== undefined) return known;
  const vocabulary = { nodes: new Set(allowList.nodes), marks: new Set(allowList.marks) };
  vocabularies.set(allowList, vocabulary);
  return vocabulary;
};

const markViolation = (
  allowList: AllowList,
  { marks }: Vocabulary,
  mark: WalkEntry,
): DocumentViolation | undefined => {
  const type = typeNameOf(mark);
  if (!marks.has(type)) return markViolationOf(allowList, type);
  return allowList.checkLinkHref && type === 'link' && !isSafeHref(hrefOf(mark))
    ? hrefViolationOf(allowList)
    : undefined;
};

/** A plain loop, because it runs over every node of a document on every write. */
const firstViolation = (
  allowList: AllowList,
  vocabulary: Vocabulary,
  nodes: ReadonlyArray<WalkEntry>,
): DocumentViolation | undefined => {
  for (const node of nodes) {
    const type = typeNameOf(node);
    if (!vocabulary.nodes.has(type)) return nodeViolationOf(allowList, type);
    for (const mark of entriesOf(node, 'marks')) {
      const violation = markViolation(allowList, vocabulary, mark);
      if (violation !== undefined) return violation;
    }
    const nested = firstViolation(allowList, vocabulary, entriesOf(node, 'content'));
    if (nested !== undefined) return nested;
  }
  return undefined;
};

/**
 * The first node or mark type outside `allowList`'s vocabulary — or the
 * first unsafe `link` `href` — in an already structurally valid document.
 *
 * Depth-first in document order, so the violation names the earliest
 * offender, and `Option.none()` when the whole tree is admissible. The
 * envelope's own `type` is not checked against the node list; only its
 * `content` children are.
 */
export const allowListViolation = (
  allowList: AllowList,
  doc: WithContent,
): Option.Option<DocumentViolation> =>
  Option.fromUndefinedOr(firstViolation(allowList, vocabularyOf(allowList), doc.content));

/**
 * The Effect-shaped write seam: succeeds with the document it was given, or
 * fails with the first {@link DocumentViolation}.
 *
 * Curried so an application can name the check once
 * (`const checkComment = checkAllowList(COMMENT)`) and apply it per write,
 * and generic in the document so the value that comes out is the exact type
 * that went in — including a branded or narrowed one.
 */
export const checkAllowList =
  (allowList: AllowList) =>
  <D extends WithContent>(doc: D): Effect.Effect<D, DocumentViolation> =>
    Effect.gen(function* () {
      const violation = allowListViolation(allowList, doc);
      // `DocumentViolation` is a yieldable tagged error; no `Effect.fail` wrapper.
      if (Option.isSome(violation)) return yield* violation.value;

      return doc;
    });

/**
 * The same walk as a `Schema.check`-compatible filter, so an allow-list can
 * be composed onto a schema rather than applied beside it.
 *
 * This is what `DocumentEnvelope.narrow` uses. The failure message is the
 * violation's own `message`, so a decode error reads exactly like the
 * write-seam error for the same document.
 */
export const allowListFilter = (allowList: AllowList): SchemaAST.Filter<WithContent> =>
  Schema.makeFilter(
    (value: WithContent) =>
      Option.match(allowListViolation(allowList, value), {
        onNone: () => true,
        onSome: (violation) => violation.message,
      }),
    {
      identifier: 'documentAllowList',
      title: `${allowList.label} allow-list`,
      description: `Rejects a document carrying a node or mark type outside ${allowList.label}'s vocabulary.`,
    },
  );
