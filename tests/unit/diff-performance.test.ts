import { describe, expect, it } from 'vitest';
import {
  buildHtmlReport,
  buildUnifiedDiff,
  computeDiff,
  DEFAULT_DIFF_OPTIONS,
  splitTextLines,
} from '../../src/lib';
import type { DiffOptions, DiffResult } from '../../src/shared/model';

const OPTIONS: DiffOptions = DEFAULT_DIFF_OPTIONS;

function makeCodeLines(count: number): string[] {
  return Array.from(
    { length: count },
    (_, index) => `function handler${index}(input) { return transform(input, ${index}); } // handler ${index}`,
  );
}

/** Deterministic non-repetitive words so similarity cannot lean on a shared template. */
function makeWords(seed: number, count: number): string[] {
  let state = seed >>> 0;
  const random = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
  const syllables = ['ka', 'to', 'mi', 'ra', 'zu', 'ne', 'lo', 'pa', 'shi', 'gu', 've', 'dru', 'fen', 'qua', 'xi', 'yo'];
  const words: string[] = [];
  for (let i = 0; i < count; i++) {
    let word = '';
    for (let k = 0; k < 3; k++) word += syllables[Math.floor(random() * syllables.length)];
    words.push(word);
  }
  return words;
}

function checkBasics(leftText: string, rightText: string, result: DiffResult): void {
  const left = splitTextLines(leftText);
  const right = splitTextLines(rightText);
  let li = 0;
  let ri = 0;
  for (const row of result.rows) {
    if (row.left) {
      expect(row.left.lineNo).toBe(li + 1);
      expect(row.left.text).toBe(left.lines[li]);
      expect(row.left.segments.map((segment) => segment.text).join('')).toBe(row.left.text);
      li++;
    }
    if (row.right) {
      expect(row.right.lineNo).toBe(ri + 1);
      expect(row.right.text).toBe(right.lines[ri]);
      expect(row.right.segments.map((segment) => segment.text).join('')).toBe(row.right.text);
      ri++;
    }
  }
  expect(li).toBe(left.lines.length);
  expect(ri).toBe(right.lines.length);
  const s = result.stats;
  expect(s.leftLines).toBe(left.lines.length);
  expect(s.rightLines).toBe(right.lines.length);
  expect(s.totalRows).toBe(result.rows.length);
  expect(s.equal + s.modified + s.removed).toBe(left.lines.length);
  expect(s.equal + s.modified + s.added).toBe(right.lines.length);
  expect(s.blocks).toBe(result.blocks.length);
  expect(s.similarity).toBeGreaterThanOrEqual(0);
  expect(s.similarity).toBeLessThanOrEqual(1);
}

describe('performance smoke — ~3000 line documents', () => {
  it('diffs 3000 lines with scattered edits quickly and deterministically', () => {
    const base = makeCodeLines(3000);
    const leftText = `${base.join('\n')}\n`;
    const modified = base.map((line, index) => (index % 97 === 0 ? `${line} // edited` : line));
    modified.splice(1500, 0, 'inserted line A', 'inserted line B');
    modified.splice(2200, 2);
    const rightText = `${modified.join('\n')}\n`;

    const start = performance.now();
    const result = computeDiff(leftText, rightText, OPTIONS);
    const elapsed = performance.now() - start;

    expect(result.stats.blocks).toBeGreaterThan(0);
    expect(result.stats.modified).toBeGreaterThan(0);
    expect(result.stats.added).toBe(2);
    expect(result.stats.removed).toBe(2);
    expect(result.stats.eofChanged).toBe(false);
    checkBasics(leftText, rightText, result);
    // Sanity: the two inserted lines are present as inserted rows, in order.
    const insertedTexts = result.rows.filter((row) => row.kind === 'inserted').map((row) => row.right?.text);
    expect(insertedTexts).toEqual(['inserted line A', 'inserted line B']);

    // A second run must produce exactly the same result.
    expect(computeDiff(leftText, rightText, OPTIONS)).toEqual(result);

    // Generous bound: measured around 3-5 ms on a laptop; protects against O(n^2) regressions.
    expect(elapsed).toBeLessThan(2500);
  });

  it('diffs 3000 lines where every line changed as a single large block', () => {
    const base = makeCodeLines(3000);
    const leftText = `${base.join('\n')}\n`;
    const rightText = `${base.map((line, index) => `${line} changed ${index}`).join('\n')}\n`;

    const start = performance.now();
    const result = computeDiff(leftText, rightText, OPTIONS);
    const elapsed = performance.now() - start;

    expect(result.stats.blocks).toBe(1);
    expect(result.stats.leftLines).toBe(3000);
    expect(result.stats.rightLines).toBe(3000);
    expect(result.stats.modified).toBe(3000);
    expect(result.stats.added).toBe(0);
    expect(result.stats.removed).toBe(0);
    expect(result.stats.equal).toBe(0);
    expect(result.blocks[0]).toMatchObject({ kind: 'modify', leftStart: 0, leftEnd: 3000, rightStart: 0, rightEnd: 3000 });
    // Lines stay aligned by similarity: first and last rows pair corresponding lines.
    expect(result.rows[0].left?.text).toBe(base[0]);
    expect(result.rows[0].right?.text).toBe(`${base[0]} changed 0`);
    expect(result.rows[2999].left?.text).toBe(base[2999]);
    expect(result.rows[2999].right?.text).toBe(`${base[2999]} changed 2999`);
    checkBasics(leftText, rightText, result);
    expect(elapsed).toBeLessThan(8000);
  });

  it('diffs 3000 completely different lines without blowing up', () => {
    const base = makeCodeLines(3000);
    const leftText = `${base.join('\n')}\n`;
    const rightText = `${Array.from({ length: 3000 }, (_, index) => `另一份完全不同的内容 ${index}，没有任何相似的行`).join('\n')}\n`;

    const start = performance.now();
    const result = computeDiff(leftText, rightText, OPTIONS);
    const elapsed = performance.now() - start;

    expect(result.stats.blocks).toBe(1);
    expect(result.stats.leftLines).toBe(3000);
    expect(result.stats.rightLines).toBe(3000);
    expect(result.rows).toHaveLength(3000);
    expect(result.stats.equal).toBe(0);
    expect(result.stats.modified).toBe(3000);
    checkBasics(leftText, rightText, result);
    expect(elapsed).toBeLessThan(8000);
  });

  it('recovers alignment for a large all-modified block with 300 inserted lines in the middle', () => {
    const words = makeWords(42, 4600);
    const leftLines = Array.from({ length: 2000 }, (_, index) => `${words[2 * index]} ${words[2 * index + 1]} ${index}`);
    const rightModified = leftLines.map((line, index) => `${line} edited${index}`);
    const rightLines = [...rightModified];
    rightLines.splice(1000, 0, ...Array.from({ length: 300 }, (_, index) => `${words[2 * index]} ${words[2 * index + 1]} inserted${index}`));
    const leftText = `${leftLines.join('\n')}\n`;
    const rightText = `${rightLines.join('\n')}\n`;

    const start = performance.now();
    const result = computeDiff(leftText, rightText, OPTIONS);
    const elapsed = performance.now() - start;

    expect(result.stats.blocks).toBe(1);
    expect(result.stats.modified).toBe(2000);
    expect(result.stats.added).toBe(300);
    expect(result.stats.removed).toBe(0);
    // Alignment survives the 300-line shift: the last row pairs the last modified line.
    const lastRow = result.rows[result.rows.length - 1];
    expect(lastRow.kind).toBe('modified');
    expect(lastRow.left?.text).toBe(leftLines[1999]);
    expect(lastRow.right?.text).toBe(rightModified[1999]);
    checkBasics(leftText, rightText, result);
    expect(elapsed).toBeLessThan(8000);
  }, 30_000);

  it('exports unified diff and HTML report for 3000 lines quickly', () => {
    const base = makeCodeLines(3000);
    const leftText = `${base.join('\n')}\n`;
    const modified = base.map((line, index) => (index % 131 === 0 ? `${line} // edited` : line));
    const rightText = `${modified.join('\n')}\n`;
    const result = computeDiff(leftText, rightText, OPTIONS);

    const patchStart = performance.now();
    const patch = buildUnifiedDiff({ leftName: 'big-left.ts', rightName: 'big-right.ts', leftText, rightText, options: OPTIONS });
    const patchElapsed = performance.now() - patchStart;
    expect(patch.startsWith('--- big-left.ts\n+++ big-right.ts\n@@ ')).toBe(true);
    expect(patch).toContain('@@ ');
    expect(patch.endsWith('\n')).toBe(true);
    expect(patchElapsed).toBeLessThan(2500);

    const reportStart = performance.now();
    const html = buildHtmlReport({
      leftName: 'big-left.ts',
      rightName: 'big-right.ts',
      leftText,
      rightText,
      result,
      options: OPTIONS,
      generatedAt: new Date(2026, 11, 15, 10, 0, 0),
      leftMeta: { path: '/tmp/big-left.ts', encoding: 'UTF-8', eol: '\n' },
      rightMeta: { path: '/tmp/big-right.ts', encoding: 'UTF-8', eol: '\r\n' },
    });
    const reportElapsed = performance.now() - reportStart;
    expect(html).toContain('<table class="diff-table">');
    expect(html.match(/data-row-kind="/g)?.length).toBe(result.rows.length);
    expect(html).not.toMatch(/<script/i);
    expect(html.length).toBeLessThan(8 * 1024 * 1024);
    expect(reportElapsed).toBeLessThan(2500);
  });
});
