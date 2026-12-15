import { describe, expect, it } from 'vitest';
import {
  buildUnifiedDiff,
  DEFAULT_CONTEXT_LINES,
  DEFAULT_DIFF_OPTIONS,
  splitTextLines,
} from '../../src/lib';
import type { DiffOptions, UnifiedDiffParams } from '../../src/shared/model';
import { DEMO_PAIR } from '../fixtures/demoPair';

const OPTIONS: DiffOptions = DEFAULT_DIFF_OPTIONS;
const IGNORE_CASE: DiffOptions = { ignoreCase: true, ignoreWhitespace: false };
const IGNORE_WS: DiffOptions = { ignoreCase: false, ignoreWhitespace: true };

function build(
  leftText: string,
  rightText: string,
  options: DiffOptions = OPTIONS,
  context?: number,
  names: { leftName?: string; rightName?: string } = {},
): string {
  const params: UnifiedDiffParams = {
    leftName: names.leftName ?? 'left.txt',
    rightName: names.rightName ?? 'right.txt',
    leftText,
    rightText,
    options,
  };
  if (context !== undefined) params.context = context;
  return buildUnifiedDiff(params);
}

interface PatchEntry {
  prefix: ' ' | '-' | '+';
  text: string;
  noNewline: boolean;
}

interface ParsedPatch {
  leftName: string;
  rightName: string;
  hunks: Array<{
    oldStart: number;
    oldCount: number;
    newStart: number;
    newCount: number;
    entries: PatchEntry[];
  }>;
}

function parsePatch(patch: string): ParsedPatch {
  expect(patch.endsWith('\n'), 'patch should end with a newline').toBe(true);
  const lines = patch.slice(0, -1).split('\n');
  expect(lines[0].startsWith('--- '), 'missing --- header').toBe(true);
  expect(lines[1].startsWith('+++ '), 'missing +++ header').toBe(true);
  const hunks: ParsedPatch['hunks'] = [];
  let i = 2;
  while (i < lines.length) {
    const header = lines[i];
    const match = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@$/.exec(header);
    expect(match, `bad hunk header: ${header}`).not.toBeNull();
    i++;
    const entries: PatchEntry[] = [];
    while (i < lines.length && !lines[i].startsWith('@@ ')) {
      const raw = lines[i];
      if (raw.startsWith('\\ ')) {
        expect(raw).toBe('\\ No newline at end of file');
        expect(entries.length).toBeGreaterThan(0);
        entries[entries.length - 1].noNewline = true;
      } else {
        const prefix = raw[0];
        expect([' ', '-', '+']).toContain(prefix);
        entries.push({ prefix: prefix as PatchEntry['prefix'], text: raw.slice(1), noNewline: false });
      }
      i++;
    }
    hunks.push({
      oldStart: Number(match![1]),
      oldCount: match![2] === undefined ? 1 : Number(match![2]),
      newStart: Number(match![3]),
      newCount: match![4] === undefined ? 1 : Number(match![4]),
      entries,
    });
  }
  return { leftName: lines[0].slice(4), rightName: lines[1].slice(4), hunks };
}

interface TextLine {
  text: string;
  hasNewline: boolean;
}

function linesWithEol(text: string): TextLine[] {
  const parsed = splitTextLines(text);
  return parsed.lines.map((line, index) => ({
    text: line,
    hasNewline: !(index === parsed.lines.length - 1 && !parsed.trailingNewline),
  }));
}

function joinLines(lines: TextLine[]): string {
  if (lines.length === 0) return '';
  return lines.map((line) => line.text).join('\n') + (lines[lines.length - 1].hasNewline ? '\n' : '');
}

/** Minimal unified-diff applier used to prove that our patches reconstruct the right side. */
function applyPatch(leftText: string, patch: string): { leftName: string; rightName: string; rightText: string } {
  const parsed = parsePatch(patch);
  const oldLines = linesWithEol(leftText);
  const out: TextLine[] = [];
  let oldPos = 0;

  for (const hunk of parsed.hunks) {
    const expectedOldIndex = hunk.oldCount > 0 ? hunk.oldStart - 1 : hunk.oldStart;
    const expectedNewIndex = hunk.newCount > 0 ? hunk.newStart - 1 : hunk.newStart;
    // Copy unchanged lines between hunks.
    while (oldPos < expectedOldIndex) {
      out.push(oldLines[oldPos]);
      oldPos++;
    }
    expect(oldPos, 'hunk old start position').toBe(expectedOldIndex);
    expect(out.length, 'hunk new start position').toBe(expectedNewIndex);

    let oldSeen = 0;
    let newSeen = 0;
    for (const entry of hunk.entries) {
      if (entry.prefix === ' ') {
        expect(oldPos, 'context line out of range').toBeLessThan(oldLines.length);
        expect(oldLines[oldPos].text, 'context text mismatch').toBe(entry.text);
        expect(oldLines[oldPos].hasNewline, 'context newline flag mismatch').toBe(!entry.noNewline);
        out.push({ text: entry.text, hasNewline: !entry.noNewline });
        oldPos++;
        oldSeen++;
        newSeen++;
      } else if (entry.prefix === '-') {
        expect(oldPos, 'deleted line out of range').toBeLessThan(oldLines.length);
        expect(oldLines[oldPos].text, 'deleted text mismatch').toBe(entry.text);
        expect(oldLines[oldPos].hasNewline, 'deleted newline flag mismatch').toBe(!entry.noNewline);
        oldPos++;
        oldSeen++;
      } else {
        out.push({ text: entry.text, hasNewline: !entry.noNewline });
        newSeen++;
      }
    }
    expect(oldSeen, 'hunk old line count').toBe(hunk.oldCount);
    expect(newSeen, 'hunk new line count').toBe(hunk.newCount);
  }

  while (oldPos < oldLines.length) {
    out.push(oldLines[oldPos]);
    oldPos++;
  }
  return { leftName: parsed.leftName, rightName: parsed.rightName, rightText: joinLines(out) };
}

describe('buildUnifiedDiff — empty and no-op cases', () => {
  it('returns an empty string when there are no differences', () => {
    expect(build('a\nb\n', 'a\nb\n')).toBe('');
    expect(build('a\nb', 'a\nb')).toBe('');
    expect(build('', '')).toBe('');
    expect(build('\n\n', '\n\n')).toBe('');
  });

  it('returns an empty string when ignore options make the files equal', () => {
    expect(build('Hello\nWorld\n', 'hello\nworld\n', IGNORE_CASE)).toBe('');
    expect(build('a  b\nc\n', 'a b\nc\n', IGNORE_WS)).toBe('');
    expect(build('  Hello\tWorld \n', 'hello world\n', { ignoreCase: true, ignoreWhitespace: true })).toBe('');
  });
});

describe('buildUnifiedDiff — format and hunk headers', () => {
  it('produces a standard patch for a single modified line', () => {
    expect(build('a\nb\nc\n', 'a\nB\nc\n')).toBe(
      ['--- left.txt', '+++ right.txt', '@@ -1,3 +1,3 @@', ' a', '-b', '+B', ' c', ''].join('\n'),
    );
  });

  it('emits headers with the provided names', () => {
    const patch = build('a\n', 'b\n', OPTIONS, undefined, {
      leftName: 'old version.txt',
      rightName: 'new version.txt',
    });
    expect(patch.split('\n')[0]).toBe('--- old version.txt');
    expect(patch.split('\n')[1]).toBe('+++ new version.txt');
  });

  it('sanitizes newlines/tabs in header names and falls back for empty names', () => {
    const patch = build('a\n', 'b\n', OPTIONS, undefined, { leftName: 'a\nb', rightName: '' });
    const lines = patch.split('\n');
    expect(lines[0]).toBe('--- a b');
    expect(lines[1]).toBe('+++ right');
    const patch2 = build('a\n', 'b\n', OPTIONS, undefined, { leftName: '', rightName: 'r\r\nx' });
    expect(patch2.split('\n')[0]).toBe('--- left');
    expect(patch2.split('\n')[1]).toBe('+++ r x');
    const patch3 = build('a\n', 'b\n', OPTIONS, undefined, { leftName: 'tab\tname', rightName: '   ' });
    expect(patch3.split('\n')[0]).toBe('--- tab name');
    expect(patch3.split('\n')[1]).toBe('+++ right');
  });

  it('handles an insertion in the middle with context', () => {
    expect(build('a\nb\nc\nd\ne\n', 'a\nb\nNEW\nc\nd\ne\n')).toBe(
      [
        '--- left.txt',
        '+++ right.txt',
        '@@ -1,5 +1,6 @@',
        ' a',
        ' b',
        '+NEW',
        ' c',
        ' d',
        ' e',
        '',
      ].join('\n'),
    );
  });

  it('handles insertion at the start', () => {
    expect(build('a\nb\nc\n', 'x\na\nb\nc\n')).toBe(
      ['--- left.txt', '+++ right.txt', '@@ -1,3 +1,4 @@', '+x', ' a', ' b', ' c', ''].join('\n'),
    );
  });

  it('handles insertion at the end', () => {
    expect(build('a\nb\nc\n', 'a\nb\nc\nd\n')).toBe(
      ['--- left.txt', '+++ right.txt', '@@ -1,3 +1,4 @@', ' a', ' b', ' c', '+d', ''].join('\n'),
    );
  });

  it('handles deletion at the start', () => {
    expect(build('a\nb\nc\n', 'b\nc\n')).toBe(
      ['--- left.txt', '+++ right.txt', '@@ -1,3 +1,2 @@', '-a', ' b', ' c', ''].join('\n'),
    );
  });

  it('handles a new file (empty left side)', () => {
    expect(build('', 'a\nb\n')).toBe(
      ['--- left.txt', '+++ right.txt', '@@ -0,0 +1,2 @@', '+a', '+b', ''].join('\n'),
    );
  });

  it('handles deletion of a whole file (empty right side)', () => {
    expect(build('a\nb\n', '')).toBe(
      ['--- left.txt', '+++ right.txt', '@@ -1,2 +0,0 @@', '-a', '-b', ''].join('\n'),
    );
    expect(build('a\n', '')).toBe(['--- left.txt', '+++ right.txt', '@@ -1 +0,0 @@', '-a', ''].join('\n'));
    expect(build('a', '')).toBe(
      ['--- left.txt', '+++ right.txt', '@@ -1 +0,0 @@', '-a', '\\ No newline at end of file', ''].join('\n'),
    );
  });

  it('handles a single empty line against an empty file', () => {
    expect(build('', '\n')).toBe(['--- left.txt', '+++ right.txt', '@@ -0,0 +1 @@', '+', ''].join('\n'));
    expect(build('\n', '')).toBe(['--- left.txt', '+++ right.txt', '@@ -1 +0,0 @@', '-', ''].join('\n'));
  });
});

describe('buildUnifiedDiff — no-newline markers', () => {
  it('marks a missing trailing newline on the new side (EOF only)', () => {
    expect(build('a\nb\nc\n', 'a\nb\nc')).toBe(
      [
        '--- left.txt',
        '+++ right.txt',
        '@@ -1,3 +1,3 @@',
        ' a',
        ' b',
        '-c',
        '+c',
        '\\ No newline at end of file',
        '',
      ].join('\n'),
    );
  });

  it('marks a missing trailing newline on the old side (EOF only)', () => {
    expect(build('a\nb\nc', 'a\nb\nc\n')).toBe(
      [
        '--- left.txt',
        '+++ right.txt',
        '@@ -1,3 +1,3 @@',
        ' a',
        ' b',
        '-c',
        '\\ No newline at end of file',
        '+c',
        '',
      ].join('\n'),
    );
  });

  it('marks the last changed line when the old side lacks a newline', () => {
    expect(build('a\nb\nc', 'a\nb\nd\n')).toBe(
      [
        '--- left.txt',
        '+++ right.txt',
        '@@ -1,3 +1,3 @@',
        ' a',
        ' b',
        '-c',
        '\\ No newline at end of file',
        '+d',
        '',
      ].join('\n'),
    );
  });

  it('marks the last changed line when the new side lacks a newline', () => {
    expect(build('a\nb\nc\n', 'a\nb\nd')).toBe(
      [
        '--- left.txt',
        '+++ right.txt',
        '@@ -1,3 +1,3 @@',
        ' a',
        ' b',
        '-c',
        '+d',
        '\\ No newline at end of file',
        '',
      ].join('\n'),
    );
  });

  it('marks both sides when neither file ends with a newline', () => {
    expect(build('a\nb\nc', 'a\nb\nd')).toBe(
      [
        '--- left.txt',
        '+++ right.txt',
        '@@ -1,3 +1,3 @@',
        ' a',
        ' b',
        '-c',
        '\\ No newline at end of file',
        '+d',
        '\\ No newline at end of file',
        '',
      ].join('\n'),
    );
  });

  it('marks a context line that lacks a trailing newline', () => {
    expect(build('a\nb\nc', 'a\nB\nc')).toBe(
      [
        '--- left.txt',
        '+++ right.txt',
        '@@ -1,3 +1,3 @@',
        ' a',
        '-b',
        '+B',
        ' c',
        '\\ No newline at end of file',
        '',
      ].join('\n'),
    );
  });
});

describe('buildUnifiedDiff — context and hunk grouping', () => {
  const leftLines = Array.from({ length: 20 }, (_, i) => `line ${i + 1}`);
  const left = `${leftLines.join('\n')}\n`;
  const right = `${leftLines.map((line, i) => (i === 2 ? 'X 3' : i === 14 ? 'X 15' : line)).join('\n')}\n`;

  it('splits distant changes into separate hunks with 3 lines of context', () => {
    expect(build(left, right)).toBe(
      [
        '--- left.txt',
        '+++ right.txt',
        '@@ -1,6 +1,6 @@',
        ' line 1',
        ' line 2',
        '-line 3',
        '+X 3',
        ' line 4',
        ' line 5',
        ' line 6',
        '@@ -12,7 +12,7 @@',
        ' line 12',
        ' line 13',
        ' line 14',
        '-line 15',
        '+X 15',
        ' line 16',
        ' line 17',
        ' line 18',
        '',
      ].join('\n'),
    );
  });

  it('uses 3 as the default context and accepts an explicit context', () => {
    expect(DEFAULT_CONTEXT_LINES).toBe(3);
    expect(build(left, right, OPTIONS, 3)).toBe(build(left, right));
  });

  it('merges hunks separated by exactly 2 * context lines', () => {
    const base = Array.from({ length: 14 }, (_, i) => `l${i + 1}`);
    const leftText = `${base.join('\n')}\n`;
    const rightText = `${base.map((line) => (line === 'l2' ? 'X2' : line === 'l9' ? 'X9' : line)).join('\n')}\n`;
    expect(build(leftText, rightText)).toBe(
      [
        '--- left.txt',
        '+++ right.txt',
        '@@ -1,12 +1,12 @@',
        ' l1',
        '-l2',
        '+X2',
        ' l3',
        ' l4',
        ' l5',
        ' l6',
        ' l7',
        ' l8',
        '-l9',
        '+X9',
        ' l10',
        ' l11',
        ' l12',
        '',
      ].join('\n'),
    );
  });

  it('splits hunks separated by 2 * context + 1 lines', () => {
    const base = Array.from({ length: 14 }, (_, i) => `l${i + 1}`);
    const leftText = `${base.join('\n')}\n`;
    const rightText = `${base.map((line) => (line === 'l2' ? 'X2' : line === 'l10' ? 'X10' : line)).join('\n')}\n`;
    expect(build(leftText, rightText)).toBe(
      [
        '--- left.txt',
        '+++ right.txt',
        '@@ -1,5 +1,5 @@',
        ' l1',
        '-l2',
        '+X2',
        ' l3',
        ' l4',
        ' l5',
        '@@ -7,7 +7,7 @@',
        ' l7',
        ' l8',
        ' l9',
        '-l10',
        '+X10',
        ' l11',
        ' l12',
        ' l13',
        '',
      ].join('\n'),
    );
  });

  it('supports context: 0', () => {
    expect(build('a\nb\nc\nd\ne\n', 'a\nB\nc\nd\nE\n', OPTIONS, 0)).toBe(
      [
        '--- left.txt',
        '+++ right.txt',
        '@@ -2 +2 @@',
        '-b',
        '+B',
        '@@ -5 +5 @@',
        '-e',
        '+E',
        '',
      ].join('\n'),
    );
  });

  it('merges adjacent changes with context: 0', () => {
    expect(build('a\nb\nc\n', 'a\nB\nC\n', OPTIONS, 0)).toBe(
      ['--- left.txt', '+++ right.txt', '@@ -2,2 +2,2 @@', '-b', '-c', '+B', '+C', ''].join('\n'),
    );
  });

  it('supports context: 1', () => {
    expect(build('a\nb\nc\nd\ne\n', 'a\nB\nc\nD\ne\n', OPTIONS, 1)).toBe(
      [
        '--- left.txt',
        '+++ right.txt',
        '@@ -1,5 +1,5 @@',
        ' a',
        '-b',
        '+B',
        ' c',
        '-d',
        '+D',
        ' e',
        '',
      ].join('\n'),
    );
  });

  it('treats negative or fractional context defensively', () => {
    const leftText = 'a\nb\nc\nd\ne\n';
    const rightText = 'a\nB\nc\nd\nE\n';
    expect(build(leftText, rightText, OPTIONS, -5)).toBe(build(leftText, rightText, OPTIONS, 0));
    expect(build(leftText, rightText, OPTIONS, 1.9)).toBe(build(leftText, rightText, OPTIONS, 1));
  });

  it('handles changes at the very first and last lines', () => {
    expect(build('a\nb\nc\n', 'A\nb\nC\n')).toBe(
      [
        '--- left.txt',
        '+++ right.txt',
        '@@ -1,3 +1,3 @@',
        '-a',
        '+A',
        ' b',
        '-c',
        '+C',
        '',
      ].join('\n'),
    );
  });
});

describe('buildUnifiedDiff — ignore options', () => {
  it('treats case-insensitive equal lines as context from the left side', () => {
    expect(build('Hello\nfoo\n', 'HELLO\nbar\n', IGNORE_CASE)).toBe(
      ['--- left.txt', '+++ right.txt', '@@ -1,2 +1,2 @@', ' Hello', '-foo', '+bar', ''].join('\n'),
    );
  });

  it('treats whitespace-insensitive equal lines as context from the left side', () => {
    expect(build('a  b\nc\n', 'a b\nd\n', IGNORE_WS)).toBe(
      ['--- left.txt', '+++ right.txt', '@@ -1,2 +1,2 @@', ' a  b', '-c', '+d', ''].join('\n'),
    );
  });

  it('reports a trailing-newline-only difference even when ignore options are on', () => {
    expect(build('Hello\n', 'hello', IGNORE_CASE)).toBe(
      [
        '--- left.txt',
        '+++ right.txt',
        '@@ -1 +1 @@',
        '-Hello',
        '+hello',
        '\\ No newline at end of file',
        '',
      ].join('\n'),
    );
  });
});

describe('buildUnifiedDiff — patches reconstruct the right side', () => {
  /** Deterministic pseudo-random generator for property cases. */
  function mulberry32(seed: number): () => number {
    let state = seed >>> 0;
    return () => {
      state |= 0;
      state = (state + 0x6d2b79f5) | 0;
      let t = Math.imul(state ^ (state >>> 15), 1 | state);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const fixtures: Array<[string, string]> = [
    ['a\nb\nc\n', 'a\nB\nc\n'],
    ['', 'a\nb\n'],
    ['a\nb\n', ''],
    ['a\n', ''],
    ['a', ''],
    ['', 'a'],
    ['', 'a\n'],
    ['a\nb\nc', 'a\nb\nd\n'],
    ['a\nb\nc\n', 'a\nb\nc'],
    ['a\nb\nc', 'a\nb\nc\n'],
    ['a\nb\nc', 'a\nb\nC'],
    ['a\nb\nc\n', 'a\nB\nc\n'],
    ['x\n', 'y\n'],
    ['a\n\nb\na\n\nc\n', 'a\nX\n\nb\na\n\nc\nd\n'],
    ['\n\n', '\n'],
    ['\n', ''],
    ['a\nb\nc\nd', 'a\nc\nd\n'],
    ['line one\nline two\nline three\n', 'line one\nline 2\nline three\nline four\n'],
    [
      Array.from({ length: 20 }, (_, i) => `line ${i + 1}`).join('\n') + '\n',
      Array.from({ length: 20 }, (_, i) => (i === 2 ? 'X 3' : i === 14 ? 'X 15' : `line ${i + 1}`)).join('\n') + '\n',
    ],
    [
      Array.from({ length: 14 }, (_, i) => `l${i + 1}`).join('\n') + '\n',
      Array.from({ length: 14 }, (_, i) => (i === 1 ? 'X2' : i === 8 ? 'X9' : `l${i + 1}`)).join('\n') + '\n',
    ],
  ];

  it('reconstructs the right side for all fixture pairs and context sizes', () => {
    for (const [leftText, rightText] of fixtures) {
      for (const context of [0, 1, 2, 3, 5]) {
        const patch = build(leftText, rightText, OPTIONS, context);
        if (patch === '') {
          expect(rightText).toBe(leftText);
          continue;
        }
        const applied = applyPatch(leftText, patch);
        expect(applied.rightText, `context=${context} left=${JSON.stringify(leftText)} right=${JSON.stringify(rightText)}`).toBe(
          rightText,
        );
        expect(applied.leftName).toBe('left.txt');
        expect(applied.rightName).toBe('right.txt');
      }
    }
  });

  it('reconstructs the right side for 40 seeded random pairs', () => {
    const rng = mulberry32(0x5eed);
    const vocab = ['alpha', 'beta', 'gamma', '', '  spaced', 'alpha changed', '新的一行', 'delta'];
    for (let iteration = 0; iteration < 40; iteration++) {
      const make = () => {
        const count = Math.floor(rng() * 10);
        const lines: string[] = [];
        for (let i = 0; i < count; i++) lines.push(vocab[Math.floor(rng() * vocab.length)]);
        const trailing = rng() < 0.6;
        if (count === 0) return trailing ? '\n' : '';
        return lines.join('\n') + (trailing ? '\n' : '');
      };
      const leftText = make();
      const rightText = make();
      const context = [0, 1, 2, 3, 4][Math.floor(rng() * 5)];
      const patch = build(leftText, rightText, OPTIONS, context);
      if (patch === '') {
        expect(rightText).toBe(leftText);
        continue;
      }
      const applied = applyPatch(leftText, patch);
      expect(applied.rightText, `iteration ${iteration} left=${JSON.stringify(leftText)} right=${JSON.stringify(rightText)}`).toBe(
        rightText,
      );
    }
  });

  it('reconstructs the right side for the bundled sample pair', () => {
    const leftName = DEMO_PAIR.left.name;
    const rightName = DEMO_PAIR.right.name;
    const patch = build(DEMO_PAIR.left.text, DEMO_PAIR.right.text, OPTIONS, undefined, { leftName, rightName });
    expect(patch).not.toBe('');
    expect(patch.startsWith(`--- ${leftName}\n+++ ${rightName}\n`)).toBe(true);
    const applied = applyPatch(DEMO_PAIR.left.text, patch);
    expect(applied.rightText).toBe(DEMO_PAIR.right.text);
    expect(applied.leftName).toBe(leftName);
    expect(applied.rightName).toBe(rightName);
  });
});
