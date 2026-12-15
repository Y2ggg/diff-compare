import { describe, expect, it } from 'vitest';
import {
  applyBlockCopy,
  buildUnifiedDiff,
  computeDiff,
  DEFAULT_DIFF_OPTIONS,
  splitTextLines,
} from '../../src/lib';
import type { DiffOptions, DiffResult, DiffRowKind } from '../../src/shared/model';

const OPTION_SETS: DiffOptions[] = [
  { ignoreCase: false, ignoreWhitespace: false },
  { ignoreCase: true, ignoreWhitespace: false },
  { ignoreCase: false, ignoreWhitespace: true },
  { ignoreCase: true, ignoreWhitespace: true },
];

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

const VOCAB = [
  'alpha',
  'beta',
  'gamma',
  'alpha changed',
  'beta changed',
  '新的一行',
  '另一行内容',
  '',
  '  spaced line',
  'delta',
  'Hello World',
  'hello world',
  'A  B',
  'A B',
  'foo bar baz',
  'foo bar qux',
  'keep line',
  'x',
  'y',
];

function randomText(rng: () => number, maxLines: number): string {
  const count = Math.floor(rng() * (maxLines + 1));
  const lines: string[] = [];
  for (let i = 0; i < count; i++) lines.push(VOCAB[Math.floor(rng() * VOCAB.length)]);
  const trailing = rng() < 0.7;
  if (count === 0) return trailing ? '\n' : '';
  return lines.join('\n') + (trailing ? '\n' : '');
}

/** Structural invariant check, returning a list of problems. */
function problems(leftText: string, rightText: string, result: DiffResult): string[] {
  const out: string[] = [];
  const left = splitTextLines(leftText);
  const right = splitTextLines(rightText);
  let li = 0;
  let ri = 0;
  let lastBlock = -1;
  const ids = new Set<string>();

  for (let r = 0; r < result.rows.length; r++) {
    const row = result.rows[r];
    if (ids.has(row.id)) out.push(`row ${r}: duplicate id`);
    ids.add(row.id);

    if (row.kind === 'equal' || row.kind === 'modified') {
      if (!row.left || !row.right) out.push(`row ${r}: ${row.kind} missing cell`);
    } else if (row.kind === 'deleted') {
      if (!row.left || row.right !== null) out.push(`row ${r}: deleted cells`);
    } else if (row.kind === 'inserted') {
      if (row.left !== null || !row.right) out.push(`row ${r}: inserted cells`);
    } else if (row.left !== null || row.right !== null || !row.eof) {
      out.push(`row ${r}: eof cells`);
    }

    if (row.kind === 'equal') {
      if (row.blockIndex !== null) out.push(`row ${r}: equal blockIndex`);
    } else {
      const block = row.blockIndex === null ? null : result.blocks[row.blockIndex];
      if (!block || r < block.rowStart || r >= block.rowEnd) out.push(`row ${r}: blockIndex`);
      if (row.blockIndex !== null) {
        if (row.blockIndex < lastBlock) out.push(`row ${r}: block order`);
        lastBlock = row.blockIndex;
      }
    }

    if (row.left) {
      if (row.left.lineNo !== li + 1) out.push(`row ${r}: left lineNo`);
      if (row.left.text !== left.lines[li]) out.push(`row ${r}: left text`);
      li++;
    }
    if (row.right) {
      if (row.right.lineNo !== ri + 1) out.push(`row ${r}: right lineNo`);
      if (row.right.text !== right.lines[ri]) out.push(`row ${r}: right text`);
      ri++;
    }

    for (const cell of [row.left, row.right]) {
      if (!cell) continue;
      if (cell.segments.map((segment) => segment.text).join('') !== cell.text) {
        out.push(`row ${r}: segments join`);
      }
      if (cell.segments.some((segment) => segment.text === '')) out.push(`row ${r}: empty segment`);
      for (let s = 1; s < cell.segments.length; s++) {
        if (cell.segments[s].type === cell.segments[s - 1].type) out.push(`row ${r}: unmerged segments`);
      }
      if (row.kind === 'equal' && cell.segments.some((segment) => segment.type !== 'equal')) {
        out.push(`row ${r}: equal row highlight`);
      }
    }
  }
  if (li !== left.lines.length) out.push('left coverage');
  if (ri !== right.lines.length) out.push('right coverage');

  let cursor = 0;
  for (let bi = 0; bi < result.blocks.length; bi++) {
    const block = result.blocks[bi];
    if (block.index !== bi) out.push(`block ${bi}: index`);
    if (block.rowStart < cursor || block.rowEnd <= block.rowStart || block.rowEnd > result.rows.length) {
      out.push(`block ${bi}: row range`);
    }
    for (let r = block.rowStart; r < block.rowEnd; r++) {
      if (result.rows[r].kind === 'equal') out.push(`block ${bi}: equal inside`);
      if (result.rows[r].blockIndex !== bi) out.push(`block ${bi}: backlink`);
    }
    cursor = Math.max(cursor, block.rowEnd);

    if (block.leftCount !== block.leftEnd - block.leftStart) out.push(`block ${bi}: leftCount`);
    if (block.rightCount !== block.rightEnd - block.rightStart) out.push(`block ${bi}: rightCount`);
    if (block.leftEnd > left.lines.length || block.rightEnd > right.lines.length) out.push(`block ${bi}: range`);
    if (block.kind === 'eof') {
      if (block.rowEnd - block.rowStart !== 1) out.push(`block ${bi}: eof rows`);
      if (block.leftCount !== 0 || block.rightCount !== 0) out.push(`block ${bi}: eof counts`);
      if (block.leftLineStart !== null || block.rightLineStart !== null) out.push(`block ${bi}: eof starts`);
      if (!block.eof) out.push(`block ${bi}: eof info`);
    } else {
      const expected = block.leftCount > 0 && block.rightCount > 0 ? 'modify' : block.leftCount > 0 ? 'delete' : 'insert';
      if (block.kind !== expected) out.push(`block ${bi}: kind`);
      if (block.leftCount > 0 ? block.leftLineStart !== block.leftStart + 1 : block.leftLineStart !== null) {
        out.push(`block ${bi}: leftLineStart`);
      }
      if (block.rightCount > 0 ? block.rightLineStart !== block.rightStart + 1 : block.rightLineStart !== null) {
        out.push(`block ${bi}: rightLineStart`);
      }
    }
  }

  const counts: Record<Exclude<DiffRowKind, 'eof'>, number> = { equal: 0, modified: 0, deleted: 0, inserted: 0 };
  for (const row of result.rows) if (row.kind !== 'eof') counts[row.kind]++;
  const s = result.stats;
  if (s.blocks !== result.blocks.length) out.push('stats.blocks');
  if (s.equal !== counts.equal) out.push('stats.equal');
  if (s.modified !== counts.modified) out.push('stats.modified');
  if (s.removed !== counts.deleted) out.push('stats.removed');
  if (s.added !== counts.inserted) out.push('stats.added');
  if (s.totalRows !== result.rows.length) out.push('stats.totalRows');
  if (s.leftLines !== left.lines.length) out.push('stats.leftLines');
  if (s.rightLines !== right.lines.length) out.push('stats.rightLines');
  if (s.eofChanged !== (left.trailingNewline !== right.trailingNewline)) out.push('stats.eofChanged');
  const denominator = left.lines.length + right.lines.length;
  const similarity = denominator === 0 ? 1 : (counts.equal * 2 + counts.modified) / denominator;
  if (Math.abs(s.similarity - similarity) > 1e-12) out.push('stats.similarity');
  return out;
}

describe('diff invariants — seeded randomized inputs', () => {
  it('keeps every structural invariant across 150 random diffs and option sets', () => {
    const rng = mulberry32(20261215);
    let checked = 0;
    for (let iteration = 0; iteration < 150; iteration++) {
      const leftText = randomText(rng, 9);
      const rightText = randomText(rng, 9);
      const options = OPTION_SETS[Math.floor(rng() * OPTION_SETS.length)];
      const result = computeDiff(leftText, rightText, options);
      expect(problems(leftText, rightText, result), `left=${JSON.stringify(leftText)} right=${JSON.stringify(rightText)}`).toEqual([]);

      // Determinism: a second computation must be deeply identical.
      const again = computeDiff(leftText, rightText, options);
      expect(again).toEqual(result);

      // blocks.empty <=> unified diff empty (for every option set).
      const patch = buildUnifiedDiff({
        leftName: 'left.txt',
        rightName: 'right.txt',
        leftText,
        rightText,
        options,
      });
      expect(patch === '').toBe(result.blocks.length === 0);
      checked++;
    }
    expect(checked).toBe(150);
  });

  it('copying the first block repeatedly always converges to identical files (both directions)', () => {
    const rng = mulberry32(424242);
    for (let iteration = 0; iteration < 100; iteration++) {
      const leftText = randomText(rng, 8);
      const rightText = randomText(rng, 8);
      const options = OPTION_SETS[Math.floor(rng() * OPTION_SETS.length)];
      for (const direction of ['left-to-right', 'right-to-left'] as const) {
        let left = leftText;
        let right = rightText;
        let converged = false;
        for (let step = 0; step < 80; step++) {
          const latest = computeDiff(left, right, options);
          if (latest.blocks.length === 0) {
            converged = true;
            break;
          }
          const copied = applyBlockCopy(left, right, latest.blocks[0], direction);
          if (copied.leftText === left && copied.rightText === right) break;
          left = copied.leftText;
          right = copied.rightText;
        }
        expect(converged, `direction=${direction} left=${JSON.stringify(leftText)} right=${JSON.stringify(rightText)}`).toBe(true);
        // The final state is identical under the active options.
        expect(computeDiff(left, right, options).blocks).toEqual([]);
        if (!options.ignoreCase && !options.ignoreWhitespace) {
          expect(left).toBe(right);
        }
      }
    }
  });

  it('copying random blocks in random directions converges (UI merge pattern)', () => {
    const rng = mulberry32(777001);
    for (let iteration = 0; iteration < 80; iteration++) {
      let left = randomText(rng, 7);
      let right = randomText(rng, 7);
      const options = OPTION_SETS[Math.floor(rng() * OPTION_SETS.length)];
      let converged = false;
      for (let step = 0; step < 120; step++) {
        const latest = computeDiff(left, right, options);
        if (latest.blocks.length === 0) {
          converged = true;
          break;
        }
        const block = latest.blocks[Math.floor(rng() * latest.blocks.length)];
        const direction = rng() < 0.5 ? 'left-to-right' : 'right-to-left';
        const copied = applyBlockCopy(left, right, block, direction);
        if (copied.leftText === left && copied.rightText === right) break;
        left = copied.leftText;
        right = copied.rightText;
      }
      expect(converged, `left=${JSON.stringify(left)} right=${JSON.stringify(right)}`).toBe(true);
    }
  });

  it('default options are the strict (non-ignoring) comparison', () => {
    expect(DEFAULT_DIFF_OPTIONS).toEqual({ ignoreCase: false, ignoreWhitespace: false });
    expect(computeDiff('Hello', 'hello').blocks.length).toBe(1);
    expect(computeDiff('a  b', 'a b').blocks.length).toBe(1);
    expect(computeDiff('Hello', 'hello', { ignoreCase: true, ignoreWhitespace: false }).blocks.length).toBe(0);
  });
});
