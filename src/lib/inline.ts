import { diffArrays } from 'diff';
import type { DiffOptions, InlineSegment } from '../shared/model';

/**
 * Tokenizer used for word/character level inline highlighting.
 *
 * Design goals:
 * - Every code point of the input belongs to exactly one token, so joining all
 *   tokens reproduces the original text verbatim.
 * - Latin words are tokens, further split on camelCase boundaries
 *   (`getUserName` -> `get`, `User`, `Name`; `HTTPServer` -> `HTTP`, `Server`).
 * - Numbers are tokens (runs of decimal digits), so `38%` -> `38`, `%`.
 * - CJK characters (Han, Kana, Hangul, CJK punctuation) are one token each,
 *   which gives character-level diffs for Chinese text.
 * - Whitespace runs are single tokens; punctuation/symbols/emoji are single
 *   tokens (with combining marks attached to their base).
 */
const RE_WHITESPACE = /^\s$/u;
const RE_CJK =
  /^[\u1100-\u11FF\u2E80-\u2EFF\u2F00-\u2FDF\u3000-\u303F\u3040-\u30FF\u3100-\u312F\u3130-\u318F\u31A0-\u31BF\u3200-\u32FF\u3300-\u33FF\u3400-\u4DBF\u4E00-\u9FFF\uA960-\uA97F\uAC00-\uD7AF\uD7B0-\uD7FF\uF900-\uFAFF\uFE30-\uFE4F]|[\u{20000}-\u{2FA1F}]$/u;
const RE_DIGIT = /^\p{Nd}$/u;
const RE_LETTER = /^\p{L}$/u;
const RE_UPPER = /^[\p{Lu}\p{Lt}]$/u;
const RE_LOWER = /^\p{Ll}$/u;
const RE_MARK = /^\p{M}$/u;

function isWhitespaceChar(ch: string): boolean {
  return RE_WHITESPACE.test(ch);
}

function isCjkChar(ch: string): boolean {
  return RE_CJK.test(ch);
}

function isWordLetterChar(ch: string): boolean {
  return !isCjkChar(ch) && RE_LETTER.test(ch);
}

/**
 * Split a run of cased letters on camelCase boundaries.
 * `getUserName` -> `get`, `User`, `Name`; `HTTPServer` -> `HTTP`, `Server`.
 */
function splitCamelCase(run: string[]): string[] {
  const out: string[] = [];
  let start = 0;
  for (let k = 1; k < run.length; k++) {
    const cur = run[k];
    const prev = run[k - 1];
    const next = run[k + 1];
    if (
      RE_UPPER.test(cur) &&
      (RE_LOWER.test(prev) || (RE_UPPER.test(prev) && next !== undefined && RE_LOWER.test(next)))
    ) {
      out.push(run.slice(start, k).join(''));
      start = k;
    }
  }
  out.push(run.slice(start).join(''));
  return out;
}

/** Break a line into inline-diff tokens. `tokens.join('') === line` always holds. */
export function tokenizeInline(line: string): string[] {
  const chars = Array.from(line);
  const tokens: string[] = [];
  let i = 0;
  while (i < chars.length) {
    const ch = chars[i];
    if (isWhitespaceChar(ch)) {
      let j = i + 1;
      while (j < chars.length && isWhitespaceChar(chars[j])) j++;
      tokens.push(chars.slice(i, j).join(''));
      i = j;
      continue;
    }
    if (isCjkChar(ch)) {
      tokens.push(ch);
      i++;
      continue;
    }
    if (RE_DIGIT.test(ch)) {
      let j = i + 1;
      while (j < chars.length && RE_DIGIT.test(chars[j])) j++;
      tokens.push(chars.slice(i, j).join(''));
      i = j;
      continue;
    }
    if (isWordLetterChar(ch)) {
      let j = i + 1;
      while (j < chars.length && (isWordLetterChar(chars[j]) || RE_MARK.test(chars[j]))) j++;
      const run = chars.slice(i, j);
      for (const word of splitCamelCase(run)) tokens.push(word);
      i = j;
      continue;
    }
    // Punctuation, symbols, emoji, ... one code point (plus attached marks).
    let j = i + 1;
    while (j < chars.length && RE_MARK.test(chars[j])) j++;
    tokens.push(chars.slice(i, j).join(''));
    i = j;
  }
  return tokens;
}

function isWhitespaceToken(token: string): boolean {
  return token.length > 0 && /^\s+$/u.test(token);
}

function tokenKey(token: string, options: DiffOptions): string {
  if (options.ignoreWhitespace && isWhitespaceToken(token)) {
    return ' ';
  }
  return options.ignoreCase ? token.toLowerCase() : token;
}

interface EdgeSplit {
  prefix: string[];
  mid: string[];
  suffix: string[];
}

/** Split leading/trailing whitespace tokens away from the middle of a line. */
function splitEdgeWhitespace(tokens: string[]): EdgeSplit {
  let start = 0;
  let end = tokens.length;
  while (start < end && isWhitespaceToken(tokens[start])) start++;
  while (end > start && isWhitespaceToken(tokens[end - 1])) end--;
  return {
    prefix: tokens.slice(0, start),
    mid: tokens.slice(start, end),
    suffix: tokens.slice(end),
  };
}

function pushSegment(list: InlineSegment[], type: InlineSegment['type'], text: string): void {
  if (text === '') return;
  const last = list[list.length - 1];
  if (last && last.type === type) {
    last.text += text;
  } else {
    list.push({ type, text });
  }
}

export interface InlineDiffResult {
  left: InlineSegment[];
  right: InlineSegment[];
}

/**
 * Inline (token level) diff between two lines.
 *
 * Both returned segment lists satisfy `segments.map(s => s.text).join('') === text`.
 * Left segments only contain `equal` / `delete`, right segments only contain
 * `equal` / `insert`. Under `ignoreCase` / `ignoreWhitespace`, equal segments may
 * carry slightly different raw text (e.g. `Hello` vs `hello`), because ignored
 * differences are not highlighted.
 */
export function diffInline(leftText: string, rightText: string, options: DiffOptions): InlineDiffResult {
  const leftTokens = tokenizeInline(leftText);
  const rightTokens = tokenizeInline(rightText);

  let leftPrefix: string[] = [];
  let leftMid: string[] = leftTokens;
  let leftSuffix: string[] = [];
  let rightPrefix: string[] = [];
  let rightMid: string[] = rightTokens;
  let rightSuffix: string[] = [];

  if (options.ignoreWhitespace) {
    const l = splitEdgeWhitespace(leftTokens);
    leftPrefix = l.prefix;
    leftMid = l.mid;
    leftSuffix = l.suffix;
    const r = splitEdgeWhitespace(rightTokens);
    rightPrefix = r.prefix;
    rightMid = r.mid;
    rightSuffix = r.suffix;
  }

  const leftKeys = leftMid.map((token) => tokenKey(token, options));
  const rightKeys = rightMid.map((token) => tokenKey(token, options));
  const changes = diffArrays(leftKeys, rightKeys);

  const leftSegments: InlineSegment[] = [];
  const rightSegments: InlineSegment[] = [];

  if (leftPrefix.length > 0) pushSegment(leftSegments, 'equal', leftPrefix.join(''));
  if (rightPrefix.length > 0) pushSegment(rightSegments, 'equal', rightPrefix.join(''));

  let li = 0;
  let ri = 0;
  for (const change of changes) {
    const count = change.count;
    if (!change.removed && !change.added) {
      pushSegment(leftSegments, 'equal', leftMid.slice(li, li + count).join(''));
      pushSegment(rightSegments, 'equal', rightMid.slice(ri, ri + count).join(''));
      li += count;
      ri += count;
      continue;
    }
    if (change.removed) {
      pushSegment(leftSegments, 'delete', leftMid.slice(li, li + count).join(''));
      li += count;
    }
    if (change.added) {
      pushSegment(rightSegments, 'insert', rightMid.slice(ri, ri + count).join(''));
      ri += count;
    }
  }

  if (leftSuffix.length > 0) pushSegment(leftSegments, 'equal', leftSuffix.join(''));
  if (rightSuffix.length > 0) pushSegment(rightSegments, 'equal', rightSuffix.join(''));

  return { left: leftSegments, right: rightSegments };
}

/** Segments for a line that is highlighted as a whole (equal / deleted / inserted rows). */
export function wholeLineSegments(
  text: string,
  type: 'equal' | 'delete' | 'insert',
): InlineSegment[] {
  if (text === '') return [];
  return [{ type, text }];
}
