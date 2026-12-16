import { describe, expect, it } from 'vitest';
import {
  applyLineInput,
  editorLines,
  ghostInfo,
  lineTextAt,
  mergeLineBackward,
  mergeLineForward,
  normalizeNewlines,
} from '../../src/ui/utils/liveEdit';

describe('liveEdit — editor line helpers', () => {
  it('normalizes CRLF and lone CR to LF', () => {
    expect(normalizeNewlines('a\r\nb\rc\n')).toBe('a\nb\nc\n');
  });

  it('exposes an editor line for every caret position, including a final newline', () => {
    expect(editorLines('')).toEqual(['']);
    expect(editorLines('a')).toEqual(['a']);
    expect(editorLines('a\n')).toEqual(['a', '']);
    expect(editorLines('a\n\n')).toEqual(['a', '', '']);
    expect(lineTextAt('a\nb', 2)).toBe('b');
    expect(lineTextAt('a\nb', 9)).toBe('');
  });

  it('places ghost lines: empty document at the top, trailing newline at the bottom', () => {
    expect(ghostInfo('')).toEqual({ position: 'leading', lineNo: 1 });
    expect(ghostInfo('a')).toEqual({ position: null, lineNo: null });
    expect(ghostInfo('a\n')).toEqual({ position: 'trailing', lineNo: 2 });
    expect(ghostInfo('a\nb\n')).toEqual({ position: 'trailing', lineNo: 3 });
    expect(ghostInfo('a\n\n')).toEqual({ position: 'trailing', lineNo: 3 });
  });
});

describe('liveEdit — applyLineInput', () => {
  it('types inside a line and keeps text stable', () => {
    const result = applyLineInput('alpha\nbeta\ngamma\n', 2, 'BETAs', 4);
    expect(result.text).toBe('alpha\nBETAs\ngamma\n');
    expect(result.caret).toEqual({ lineNo: 2, col: 4 });
    expect(result.structural).toBe(false);
  });

  it('presses Enter at the end of a last line without a trailing newline', () => {
    const result = applyLineInput('abc', 1, 'abc\n', 4);
    expect(result.text).toBe('abc\n');
    expect(result.caret).toEqual({ lineNo: 2, col: 0 });
    expect(result.structural).toBe(true);
    expect(ghostInfo(result.text)).toEqual({ position: 'trailing', lineNo: 2 });
  });

  it('presses Enter at the end of a line that already ends with a newline', () => {
    const result = applyLineInput('abc\n', 1, 'abc\n', 4);
    expect(result.text).toBe('abc\n\n');
    expect(result.caret).toEqual({ lineNo: 2, col: 0 });
    expect(editorLines(result.text)).toEqual(['abc', '', '']);
  });

  it('splits a line in the middle and places the caret on the new line', () => {
    const result = applyLineInput('hello world', 1, 'hello\nworld', 6);
    expect(result.text).toBe('hello\nworld');
    expect(result.caret).toEqual({ lineNo: 2, col: 0 });
    expect(result.structural).toBe(true);
  });

  it('pastes multiline CRLF text and places the caret after the last pasted line', () => {
    const pasted = 'one\r\ntwo\r\nthree\r\n';
    const result = applyLineInput('', 1, pasted, pasted.length);
    expect(result.text).toBe('one\ntwo\nthree\n');
    expect(result.caret).toEqual({ lineNo: 4, col: 0 });
    expect(editorLines(result.text)).toEqual(['one', 'two', 'three', '']);
  });

  it('types into the trailing ghost line, turning it into a real line', () => {
    const result = applyLineInput('abc\n', 2, 'XYZ', 3);
    expect(result.text).toBe('abc\nXYZ');
    expect(result.caret).toEqual({ lineNo: 2, col: 3 });
    expect(ghostInfo(result.text)).toEqual({ position: null, lineNo: null });
  });

  it('types into the leading ghost line of an empty document', () => {
    const result = applyLineInput('', 1, 'first', 5);
    expect(result.text).toBe('first');
    expect(result.caret).toEqual({ lineNo: 1, col: 5 });
  });

  it('clears the only line of a document', () => {
    const result = applyLineInput('abc', 1, '', 0);
    expect(result.text).toBe('');
    expect(result.caret).toEqual({ lineNo: 1, col: 0 });
    expect(ghostInfo(result.text)).toEqual({ position: 'leading', lineNo: 1 });
  });

  it('handles replacing a selection with multiline text', () => {
    const result = applyLineInput('hello world', 1, 'a\nb', 3);
    expect(result.text).toBe('a\nb');
    expect(result.caret).toEqual({ lineNo: 2, col: 1 });
  });
});

describe('liveEdit — line merging', () => {
  it('Backspace at column 0 merges with the previous line and places the caret at the join', () => {
    const result = mergeLineBackward('alpha\nbeta\ngamma', 2);
    expect(result).not.toBeNull();
    expect(result!.text).toBe('alphabeta\ngamma');
    expect(result!.caret).toEqual({ lineNo: 1, col: 5 });
    expect(result!.structural).toBe(true);
  });

  it('Backspace at the start of the ghost line removes the trailing newline', () => {
    const result = mergeLineBackward('abc\n', 2);
    expect(result!.text).toBe('abc');
    expect(result!.caret).toEqual({ lineNo: 1, col: 3 });
    expect(ghostInfo(result!.text)).toEqual({ position: null, lineNo: null });
  });

  it('Backspace at the start of the first line is a no-op', () => {
    expect(mergeLineBackward('abc', 1)).toBeNull();
    expect(mergeLineBackward('', 1)).toBeNull();
  });

  it('Delete at the end of a line merges the next line forward', () => {
    const result = mergeLineForward('alpha\nbeta\ngamma', 1);
    expect(result!.text).toBe('alphabeta\ngamma');
    expect(result!.caret).toEqual({ lineNo: 1, col: 5 });
  });

  it('Delete at the end of the last content line removes the trailing newline', () => {
    const result = mergeLineForward('abc\n', 1);
    expect(result!.text).toBe('abc');
    expect(result!.caret).toEqual({ lineNo: 1, col: 3 });
  });

  it('Delete on the last line without a next line is a no-op', () => {
    expect(mergeLineForward('abc', 1)).toBeNull();
    expect(mergeLineForward('', 1)).toBeNull();
  });
});
