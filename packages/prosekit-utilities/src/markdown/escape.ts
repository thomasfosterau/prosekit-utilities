/**
 * CommonMark escaping: literal text, code spans and link destinations.
 *
 * @module
 */

import * as Array from 'effect/Array';

/**
 * Every CommonMark inline metacharacter, and the colon of a bare URL: GFM
 * links `https://…` in plain text, and would take the backslashes that escape
 * the rest of it as part of the address.
 */
const METACHARACTERS = /[\\`*_{}[\]()#+\-.!<>|~&]|:(?=\/\/)/g;

/** Line endings inside literal text, with the spaces around them. */
const LINE_ENDINGS = /[ \t]*[\r\n]+[ \t]*/g;

/**
 * Backslash-escapes the CommonMark inline metacharacters in literal text, so
 * an author's `*` stays an asterisk instead of opening emphasis. A line
 * ending in the text is whitespace, not a line of Markdown, so it becomes a
 * single space.
 *
 * Exported because an application's own node serialiser emits literal text
 * too — a mention's `@label`, a caption — and must escape it the same way
 * the stock serialisers do.
 */
export function escapeMarkdown(text: string): string {
  const line = /[\r\n]/.test(text) ? text.replace(LINE_ENDINGS, ' ') : text;
  return line.replace(METACHARACTERS, '\\$&');
}

/** The length of the longest run of backticks in `text`. */
export const longestBacktickRun = (text: string): number =>
  Array.reduce(text.match(/`+/g) ?? [], 0, (longest, run) => Math.max(longest, run.length));

/**
 * `text` as a code span: the fence is one backtick longer than any run inside
 * it, and the content is padded with the space a reader strips wherever it
 * would otherwise lose its own spaces or run into the fence.
 */
export const codeSpan = (text: string): string => {
  const code = text.replace(/\r\n|[\r\n]/g, ' ');
  if (code === '') return '';
  const fence = '`'.repeat(longestBacktickRun(code) + 1);
  const losesItsSpaces = /^ .*[^ ].* $/.test(code);
  const pad = code.startsWith('`') || code.endsWith('`') || losesItsSpaces ? ' ' : '';
  return `${fence}${pad}${code}${pad}${fence}`;
};

/**
 * A URL as a link or image destination that cannot end early.
 *
 * Tabs and line endings go, as a URL parser drops them; whitespace, control
 * characters, angle brackets, quotes and backticks are percent-encoded, as it
 * encodes them; and the punctuation Markdown would read is backslash-escaped.
 */
export const linkDestination = (url: string): string =>
  url
    .trim()
    .replace(/[\t\r\n]/g, '')
    .replace(/[\s\p{Cc}<>"`]/gu, (character) => encodeURIComponent(character))
    .replace(/[\\()]|&(?=#?[\da-z]+;)/gi, '\\$&');
