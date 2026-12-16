/**
 * Pure line-editing helpers for the directly editable diff panes.
 *
 * Documents use the diff engine's convention: text is normalized to LF and a
 * final newline is a terminator flag rather than an extra line. To let people
 * edit directly like in a text editor, the UI adds a "ghost" line:
 *
 * - an empty document exposes its first (only) line at the top;
 * - a document ending in a newline exposes the empty line after that newline
 *   at the bottom.
 *
 * Typing into a ghost line, pressing Enter, or merging lines therefore maps
 * back to ordinary strings without any special cases in the diff engine.
 */

export interface Caret {
  /** 1-based editor line number (matches the diff row line number). */
  lineNo: number;
  /** 0-based column inside that line. */
  col: number;
}

export interface LineEditResult {
  text: string;
  caret: Caret;
  /** True when the number of lines changed (Enter, paste with newlines, merge). */
  structural: boolean;
}

export type GhostPosition = 'leading' | 'trailing' | null;

export interface GhostInfo {
  position: GhostPosition;
  /** 1-based editor line number of the ghost line, or null when there is none. */
  lineNo: number | null;
}

/** Normalize pasted / typed CRLF and lone CR to LF. */
export function normalizeNewlines(raw: string): string {
  return raw.replace(/\r\n?/g, '\n');
}

/**
 * Editor lines: unlike the diff engine's `splitTextLines`, a final newline
 * produces a trailing empty line so every caret position has a visible row.
 * The result always has at least one entry.
 */
export function editorLines(text: string): string[] {
  return text.split('\n');
}

export function lineTextAt(text: string, lineNo: number): string {
  return editorLines(text)[lineNo - 1] ?? '';
}

/**
 * Which implicit empty line the editable view should expose for a document.
 * Empty documents expose line 1 at the start; documents ending in a newline
 * expose the blank line after the terminator at the end.
 */
export function ghostInfo(text: string): GhostInfo {
  if (text === '') return { position: 'leading', lineNo: 1 };
  if (text.endsWith('\n')) return { position: 'trailing', lineNo: text.split('\n').length };
  return { position: null, lineNo: null };
}

/**
 * Locate the caret after replacing one editor line with a (possibly multiline)
 * textarea value. `rawSelectionStart` is the textarea's selection offset in
 * the raw value (before CRLF normalization).
 */
function caretForValue(rawValue: string, rawSelectionStart: number): { lineOffset: number; col: number } {
  const normalized = normalizeNewlines(rawValue);
  const rawStart = Math.max(0, Math.min(rawValue.length, rawSelectionStart));
  let remaining = normalizeNewlines(rawValue.slice(0, rawStart)).length;
  const parts = normalized.split('\n');
  for (let i = 0; i < parts.length; i += 1) {
    if (i === parts.length - 1) {
      return { lineOffset: i, col: Math.max(0, Math.min(parts[i].length, remaining)) };
    }
    if (remaining <= parts[i].length) {
      return { lineOffset: i, col: remaining };
    }
    remaining -= parts[i].length + 1;
  }
  return { lineOffset: parts.length - 1, col: 0 };
}

/**
 * Apply a textarea value change to one editor line. Handles typing, Enter
 * (newline in the value), multiline paste, and CRLF normalization.
 */
export function applyLineInput(
  text: string,
  lineNo: number,
  rawValue: string,
  rawSelectionStart: number,
): LineEditResult {
  const normalized = normalizeNewlines(rawValue);
  const parts = normalized.split('\n');
  const lines = editorLines(text);
  const index = Math.max(0, Math.min(lines.length - 1, lineNo - 1));
  lines.splice(index, 1, ...parts);
  const { lineOffset, col } = caretForValue(rawValue, rawSelectionStart);
  return {
    text: lines.join('\n'),
    caret: { lineNo: index + 1 + lineOffset, col },
    structural: parts.length > 1,
  };
}

/** Backspace at column 0: merge the current line into the previous one. */
export function mergeLineBackward(text: string, lineNo: number): LineEditResult | null {
  const lines = editorLines(text);
  if (lineNo <= 1 || lineNo > lines.length) return null;
  const prevLength = lines[lineNo - 2].length;
  lines[lineNo - 2] = lines[lineNo - 2] + lines[lineNo - 1];
  lines.splice(lineNo - 1, 1);
  return {
    text: lines.join('\n'),
    caret: { lineNo: lineNo - 1, col: prevLength },
    structural: true,
  };
}

/** Delete at end of line: merge the next line into the current one. */
export function mergeLineForward(text: string, lineNo: number): LineEditResult | null {
  const lines = editorLines(text);
  if (lineNo < 1 || lineNo >= lines.length) return null;
  const col = lines[lineNo - 1].length;
  lines[lineNo - 1] = lines[lineNo - 1] + lines[lineNo];
  lines.splice(lineNo, 1);
  return {
    text: lines.join('\n'),
    caret: { lineNo, col },
    structural: true,
  };
}
