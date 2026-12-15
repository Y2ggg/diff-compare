import type { Eol } from '../shared/contracts';
import type { DiffOptions } from '../shared/model';

export interface ParsedText {
  /** Line contents without line endings. `[]` for a completely empty text. */
  lines: string[];
  /** Whether the original text ended with a newline (`\n`). */
  trailingNewline: boolean;
}

/**
 * Split LF-normalized text into lines.
 *
 * The model is intentionally the same one editors and `diff` use:
 * - `""`            -> 0 lines, no trailing newline
 * - `"a"`           -> `["a"]`, no trailing newline
 * - `"a\n"`         -> `["a"]`, trailing newline
 * - `"a\nb"`        -> `["a", "b"]`, no trailing newline
 * - `"\n"`          -> `[""]`, trailing newline (one empty line)
 * - `"a\n\n"`       -> `["a", ""]`, trailing newline
 */
export function splitTextLines(text: string): ParsedText {
  const source = typeof text === 'string' ? text : '';
  if (source === '') return { lines: [], trailingNewline: false };
  const trailingNewline = source.endsWith('\n');
  const body = trailingNewline ? source.slice(0, -1) : source;
  return { lines: body.split('\n'), trailingNewline };
}

/**
 * Inverse of `splitTextLines`, tolerating the two non-representable shapes:
 * - zero lines with a trailing newline becomes `"\n"` (one empty line);
 * - a trailing empty line always implies a trailing newline.
 */
export function serializeLines(lines: string[], trailingNewline: boolean): string {
  if (lines.length === 0) return trailingNewline ? '\n' : '';
  const body = lines.join('\n');
  if (trailingNewline || lines[lines.length - 1] === '') return `${body}\n`;
  return body;
}

/**
 * Number of lines in an LF-normalized text. An empty text has zero lines and a
 * trailing newline does not start an extra line.
 */
export function countLines(text: string): number {
  if (typeof text !== 'string' || text === '') return 0;
  const parts = text.split('\n');
  return text.endsWith('\n') ? parts.length - 1 : parts.length;
}

function detectEol(raw: string): Eol {
  let crlf = 0;
  let lf = 0;
  let cr = 0;
  let first: Eol | null = null;
  for (let i = 0; i < raw.length; i++) {
    const code = raw.charCodeAt(i);
    if (code === 13) {
      if (raw.charCodeAt(i + 1) === 10) {
        crlf++;
        if (first === null) first = '\r\n';
        i++;
      } else {
        cr++;
        if (first === null) first = '\r';
      }
    } else if (code === 10) {
      lf++;
      if (first === null) first = '\n';
    }
  }
  const max = Math.max(crlf, lf, cr);
  if (max === 0) return '\n';
  // Dominant line ending wins; ties go to whichever appeared first.
  if (first === '\r\n' && crlf === max) return '\r\n';
  if (first === '\n' && lf === max) return '\n';
  if (first === '\r' && cr === max) return '\r';
  if (crlf === max) return '\r\n';
  if (lf === max) return '\n';
  return '\r';
}

/**
 * Normalize raw text coming from a textarea / paste buffer to LF.
 * The dominant line ending of the input is reported so callers can either
 * adopt it (pasted text) or keep their document's existing EOL.
 */
export function normalizeEditedText(raw: string): { text: string; eol: Eol } {
  const source = typeof raw === 'string' ? raw : '';
  return {
    text: source.replace(/\r\n?/g, '\n'),
    eol: detectEol(source),
  };
}

/**
 * Canonical form of a line used for equality and similarity comparisons.
 * With `ignoreWhitespace`, leading/trailing whitespace is removed and inner
 * whitespace runs collapse to a single space; with `ignoreCase`, text is
 * lower-cased.
 */
export function normalizeLine(line: string, options: DiffOptions): string {
  let value = line;
  if (options.ignoreWhitespace) value = value.trim().replace(/\s+/g, ' ');
  if (options.ignoreCase) value = value.toLowerCase();
  return value;
}

/** Render UTF-8 byte length for reports. */
export function utf8ByteLength(text: string): number {
  if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(text).byteLength;
  return unescape(encodeURIComponent(text)).length;
}
