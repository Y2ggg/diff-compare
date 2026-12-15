import { describe, expect, it } from 'vitest';
import {
  applyBlockCopy,
  computeDiff,
  DEFAULT_DIFF_OPTIONS,
  splitTextLines,
} from '../../src/lib';
import type { CopyDirection, DiffOptions, DiffResult } from '../../src/shared/model';
import { DEMO_PAIR } from '../fixtures/demoPair';

const OPTIONS: DiffOptions = DEFAULT_DIFF_OPTIONS;

function copyBlock(
  leftText: string,
  rightText: string,
  direction: CopyDirection,
  blockIndex = 0,
  options: DiffOptions = OPTIONS,
) {
  const before = computeDiff(leftText, rightText, options);
  const block = before.blocks[blockIndex];
  expect(block, `block ${blockIndex} should exist`).toBeDefined();
  const next = applyBlockCopy(leftText, rightText, block, direction);
  const after = computeDiff(next.leftText, next.rightText, options);
  return { before, block, next, after };
}

function expectConverges(leftText: string, rightText: string, direction: CopyDirection, options: DiffOptions = OPTIONS): void {
  let left = leftText;
  let right = rightText;
  let converged = false;
  for (let step = 0; step < 40; step++) {
    const result = computeDiff(left, right, options);
    if (result.blocks.length === 0) {
      converged = true;
      break;
    }
    // Always merge the first remaining block, like repeated "copy to right/left".
    const next = applyBlockCopy(left, right, result.blocks[0], direction);
    expect(next.leftText === left && next.rightText === right).toBe(false);
    left = next.leftText;
    right = next.rightText;
  }
  expect(converged).toBe(true);
  expect(computeDiff(left, right, options).blocks).toEqual([]);
  if (!options.ignoreCase && !options.ignoreWhitespace) {
    expect(left).toBe(right);
  }
}

describe('applyBlockCopy — content blocks', () => {
  it('copies a modified line to the right and to the left', () => {
    const left = 'alpha\nbeta\n';
    const right = 'alpha changed\nbeta\n';

    const toRight = copyBlock(left, right, 'left-to-right');
    expect(toRight.before.blocks[0].kind).toBe('modify');
    expect(toRight.next.leftText).toBe(left);
    expect(toRight.next.rightText).toBe('alpha\nbeta\n');
    expect(toRight.after.blocks).toEqual([]);
    expect(toRight.after.stats.equal).toBe(2);

    const toLeft = copyBlock(left, right, 'right-to-left');
    expect(toLeft.next.leftText).toBe('alpha changed\nbeta\n');
    expect(toLeft.next.rightText).toBe(right);
    expect(toLeft.after.blocks).toEqual([]);
  });

  it('copies an inserted block to the right (insert) and to the left (delete)', () => {
    const left = 'a\nNEW\nb\n';
    const right = 'a\nb\n';
    const before = computeDiff(left, right);
    expect(before.blocks[0]).toMatchObject({ kind: 'delete', leftStart: 1, leftEnd: 2, rightStart: 1, rightEnd: 1 });

    const toRight = copyBlock(left, right, 'left-to-right');
    expect(toRight.next.leftText).toBe(left);
    expect(toRight.next.rightText).toBe('a\nNEW\nb\n');
    expect(toRight.after.blocks).toEqual([]);

    const toLeft = copyBlock(left, right, 'right-to-left');
    expect(toLeft.next.leftText).toBe('a\nb\n');
    expect(toLeft.next.rightText).toBe(right);
    expect(toLeft.after.blocks).toEqual([]);
  });

  it('copies a right-only line to the right (delete) and to the left (insert)', () => {
    const left = 'a\nb\n';
    const right = 'a\nOLD\nb\n';
    const before = computeDiff(left, right);
    expect(before.blocks[0]).toMatchObject({ kind: 'insert', leftStart: 1, leftEnd: 1, rightStart: 1, rightEnd: 2 });

    const toRight = copyBlock(left, right, 'left-to-right');
    expect(toRight.next.leftText).toBe(left);
    expect(toRight.next.rightText).toBe('a\nb\n');
    expect(toRight.after.blocks).toEqual([]);

    const toLeft = copyBlock(left, right, 'right-to-left');
    expect(toLeft.next.leftText).toBe('a\nOLD\nb\n');
    expect(toLeft.next.rightText).toBe(right);
    expect(toLeft.after.blocks).toEqual([]);
  });

  it('copies a mixed modify + insert block as a whole', () => {
    const left = 'alpha\nbeta\n';
    const right = 'alpha changed\nbeta changed\nextra\n';
    const before = computeDiff(left, right);
    expect(before.blocks).toHaveLength(1);
    expect(before.blocks[0]).toMatchObject({ kind: 'modify', leftStart: 0, leftEnd: 2, rightStart: 0, rightEnd: 3 });

    const toRight = copyBlock(left, right, 'left-to-right');
    expect(toRight.next.rightText).toBe(left);
    expect(toRight.after.blocks).toEqual([]);

    const toLeft = copyBlock(left, right, 'right-to-left');
    expect(toLeft.next.leftText).toBe(right);
    expect(toLeft.after.blocks).toEqual([]);
  });

  it('copies a mixed modify + delete block as a whole', () => {
    const left = 'alpha\nold extra\nbeta\n';
    const right = 'alpha changed\nbeta changed\n';
    const before = computeDiff(left, right);
    expect(before.blocks).toHaveLength(1);
    expect(before.blocks[0]).toMatchObject({ kind: 'modify', leftStart: 0, leftEnd: 3, rightStart: 0, rightEnd: 2 });

    const toRight = copyBlock(left, right, 'left-to-right');
    expect(toRight.next.rightText).toBe(left);
    expect(toRight.after.blocks).toEqual([]);

    const toLeft = copyBlock(left, right, 'right-to-left');
    expect(toLeft.next.leftText).toBe(right);
    expect(toLeft.after.blocks).toEqual([]);
  });

  it('can copy a non-first block without touching the rest', () => {
    const left = 'l1\nl2\nl3\nl4\nl5\n';
    const right = 'l1\nL2\nl3\nl4\nNEW\nl5\n';
    const before = computeDiff(left, right);
    expect(before.blocks.map((block) => block.kind)).toEqual(['modify', 'insert']);

    // Copy the second block (insert "NEW") to the right: right loses NEW.
    const firstCopy = copyBlock(left, right, 'left-to-right', 1);
    expect(firstCopy.next.leftText).toBe(left);
    expect(firstCopy.next.rightText).toBe('l1\nL2\nl3\nl4\nl5\n');
    expect(firstCopy.after.blocks.map((block) => block.kind)).toEqual(['modify']);
    expect(firstCopy.after.rows[1].left?.text).toBe('l2');
    expect(firstCopy.after.rows[1].right?.text).toBe('L2');

    // Copy the first block (modify "l2") to the left: left gains L2, NEW stays only on the right.
    const secondCopy = copyBlock(left, right, 'right-to-left', 0);
    expect(secondCopy.next.leftText).toBe('l1\nL2\nl3\nl4\nl5\n');
    expect(secondCopy.next.rightText).toBe(right);
    expect(secondCopy.after.blocks.map((block) => block.kind)).toEqual(['insert']);
    expect(secondCopy.after.rows.map((row) => row.kind)).toEqual(['equal', 'equal', 'equal', 'equal', 'inserted', 'equal']);
    expect(secondCopy.after.rows[3].left?.text).toBe('l4');
    expect(secondCopy.after.rows[4].left).toBeNull();
    expect(secondCopy.after.rows[4].right?.text).toBe('NEW');
  });

  it('handles a copy into an empty target (insert / delete all lines)', () => {
    const left = 'alpha\nbeta';
    const right = '';
    const toRight = copyBlock(left, right, 'left-to-right');
    expect(toRight.next.leftText).toBe(left);
    expect(toRight.next.rightText).toBe('alpha\nbeta');
    expect(toRight.after.blocks).toEqual([]);

    const leftEmpty = '';
    const rightFull = 'one\ntwo';
    const toLeft = copyBlock(leftEmpty, rightFull, 'right-to-left');
    expect(toLeft.next.leftText).toBe('one\ntwo');
    expect(toLeft.next.rightText).toBe(rightFull);
    expect(toLeft.after.blocks).toEqual([]);
  });
});

describe('applyBlockCopy — trailing newline preservation', () => {
  it('preserves the target trailing newline when copying content (target has EOL, source does not)', () => {
    const left = 'a\nX\nb'; // no trailing newline
    const right = 'a\nb\n'; // trailing newline
    const before = computeDiff(left, right);
    expect(before.blocks.map((block) => block.kind)).toEqual(['delete', 'eof']);

    const copied = copyBlock(left, right, 'left-to-right', 0);
    // Content copy: right gets "X" but keeps its trailing newline.
    expect(copied.next.leftText).toBe(left);
    expect(copied.next.rightText).toBe('a\nX\nb\n');
    expect(copied.after.blocks.map((block) => block.kind)).toEqual(['eof']);
    expect(copied.after.rows.map((row) => row.kind)).toEqual(['equal', 'equal', 'equal', 'eof']);

    // Copying the remaining EOF block fixes the trailing newline.
    const eofCopy = copyBlock(copied.next.leftText, copied.next.rightText, 'left-to-right', 0);
    expect(eofCopy.block.kind).toBe('eof');
    expect(eofCopy.next.rightText).toBe('a\nX\nb');
    expect(eofCopy.after.blocks).toEqual([]);
  });

  it('preserves the target trailing newline when copying content (target has no EOL, source has EOL)', () => {
    const left = 'a\nX\nb\n'; // trailing newline
    const right = 'a\nb'; // no trailing newline
    const before = computeDiff(left, right);
    expect(before.blocks.map((block) => block.kind)).toEqual(['delete', 'eof']);

    const copied = copyBlock(left, right, 'left-to-right', 0);
    expect(copied.next.rightText).toBe('a\nX\nb');
    expect(copied.after.blocks.map((block) => block.kind)).toEqual(['eof']);
    expect(copied.after.rows.map((row) => row.kind)).toEqual(['equal', 'equal', 'equal', 'eof']);

    const eofCopy = copyBlock(copied.next.leftText, copied.next.rightText, 'left-to-right', 0);
    expect(eofCopy.next.rightText).toBe('a\nX\nb\n');
    expect(eofCopy.after.blocks).toEqual([]);
  });

  it('keeps the target trailing newline on the left side as well', () => {
    const left = 'a\nb'; // no trailing newline
    const right = 'a\nNEW\nb\n'; // trailing newline
    const before = computeDiff(left, right);
    expect(before.blocks.map((block) => block.kind)).toEqual(['insert', 'eof']);

    const copied = copyBlock(left, right, 'right-to-left', 0);
    // Left gets "NEW" but keeps its own (missing) trailing newline.
    expect(copied.next.leftText).toBe('a\nNEW\nb');
    expect(copied.next.rightText).toBe(right);
    expect(copied.after.blocks.map((block) => block.kind)).toEqual(['eof']);

    const eofCopy = copyBlock(copied.next.leftText, copied.next.rightText, 'right-to-left', 0);
    expect(eofCopy.next.leftText).toBe('a\nNEW\nb\n');
    expect(eofCopy.after.blocks).toEqual([]);
  });

  it('keeps target trailing newlines across copies of inserted lines with existing blank lines', () => {
    const left = 'a\n\nb\n';
    const right = 'a\nb\n';
    const copied = copyBlock(left, right, 'left-to-right');
    expect(copied.next.rightText).toBe('a\n\nb\n');
    expect(copied.after.blocks).toEqual([]);

    const reversed = copyBlock('a\nb\n', 'a\n\nb\n', 'right-to-left');
    expect(reversed.next.leftText).toBe('a\n\nb\n');
    expect(reversed.after.blocks).toEqual([]);
  });
});

describe('applyBlockCopy — EOF blocks', () => {
  it('adds a missing trailing newline (left has EOL, right does not)', () => {
    const left = 'a\nb\n';
    const right = 'a\nb';
    const result = computeDiff(left, right);
    expect(result.blocks).toHaveLength(1);
    expect(result.blocks[0]).toMatchObject({ kind: 'eof', eof: { left: true, right: false } });

    const toRight = copyBlock(left, right, 'left-to-right');
    expect(toRight.next.leftText).toBe(left);
    expect(toRight.next.rightText).toBe('a\nb\n');
    expect(toRight.after.blocks).toEqual([]);

    const toLeft = copyBlock(left, right, 'right-to-left');
    expect(toLeft.next.leftText).toBe('a\nb');
    expect(toLeft.next.rightText).toBe(right);
    expect(toLeft.after.blocks).toEqual([]);
  });

  it('removes a trailing newline (left has none, right has one)', () => {
    const left = 'a\nb';
    const right = 'a\nb\n';
    const result = computeDiff(left, right);
    expect(result.blocks).toHaveLength(1);
    expect(result.blocks[0]).toMatchObject({ kind: 'eof', eof: { left: false, right: true } });

    const toRight = copyBlock(left, right, 'left-to-right');
    expect(toRight.next.rightText).toBe('a\nb');
    expect(toRight.after.blocks).toEqual([]);

    const toLeft = copyBlock(left, right, 'right-to-left');
    expect(toLeft.next.leftText).toBe('a\nb\n');
    expect(toLeft.after.blocks).toEqual([]);
  });

  it('works on a one-line file', () => {
    const left = 'line\n';
    const right = 'line';
    const toRight = copyBlock(left, right, 'left-to-right');
    expect(toRight.next.rightText).toBe('line\n');
    expect(toRight.after.blocks).toEqual([]);

    const toLeft = copyBlock(left, right, 'right-to-left');
    expect(toLeft.next.leftText).toBe('line');
    expect(toLeft.after.blocks).toEqual([]);
  });

  it('fixes EOF on the left when the right side is empty', () => {
    // left is a single newline; right is empty.
    const left = '\n';
    const right = '';
    const before = computeDiff(left, right);
    expect(before.blocks.map((block) => block.kind)).toEqual(['delete', 'eof']);

    // Copying the EOF block alone makes the left side equal to the empty right side.
    const toRight = copyBlock(left, right, 'left-to-right', 1);
    expect(toRight.next.leftText).toBe(left);
    expect(toRight.next.rightText).toBe('\n');
    expect(toRight.after.blocks).toEqual([]);

    const toLeft = copyBlock(left, right, 'right-to-left', 1);
    expect(toLeft.next.leftText).toBe('');
    expect(toLeft.next.rightText).toBe(right);
    expect(toLeft.after.blocks).toEqual([]);
  });

  it('fixes EOF on the right when the left side is empty', () => {
    const left = '';
    const right = '\n';
    const before = computeDiff(left, right);
    expect(before.blocks.map((block) => block.kind)).toEqual(['insert', 'eof']);

    const toRight = copyBlock(left, right, 'left-to-right', 1);
    expect(toRight.next.leftText).toBe(left);
    expect(toRight.next.rightText).toBe('');
    expect(toRight.after.blocks).toEqual([]);

    const toLeft = copyBlock(left, right, 'right-to-left', 1);
    expect(toLeft.next.leftText).toBe('\n');
    expect(toLeft.next.rightText).toBe(right);
    expect(toLeft.after.blocks).toEqual([]);
  });

  it('drops trailing empty lines when setting a target to "no trailing newline"', () => {
    const left = 'a\nb\n\n';
    const right = 'a\nb';
    const before = computeDiff(left, right);
    expect(before.blocks.map((block) => block.kind)).toEqual(['delete', 'eof']);

    const toLeft = copyBlock(left, right, 'right-to-left', 1);
    expect(toLeft.next.leftText).toBe('a\nb');
    expect(toLeft.after.blocks).toEqual([]);
  });

  it('does not change content lines when copying an EOF block', () => {
    const left = 'a\nb\nc\n';
    const right = 'a\nb\nc';
    const eof = computeDiff(left, right).blocks[0];
    expect(eof.kind).toBe('eof');
    const next = applyBlockCopy(left, right, eof, 'left-to-right');
    expect(next.leftText).toBe(left);
    expect(next.rightText).toBe('a\nb\nc\n');
    expect(splitTextLines(next.rightText).lines).toEqual(['a', 'b', 'c']);
  });
});

describe('applyBlockCopy — convergence and robustness', () => {
  it('converges on the sample pair in both directions and matches the exact result', () => {
    const left = DEMO_PAIR.left.text;
    const right = DEMO_PAIR.right.text;
    expectConverges(left, right, 'left-to-right');
    expectConverges(left, right, 'right-to-left');

    // Repeated first-block merging left-to-right drives right to left's content.
    let l = left;
    let r = right;
    let steps = 0;
    while (steps < 40) {
      const result = computeDiff(l, r);
      if (result.blocks.length === 0) break;
      const next = applyBlockCopy(l, r, result.blocks[0], 'left-to-right');
      l = next.leftText;
      r = next.rightText;
      steps++;
    }
    expect(steps).toBe(10);
    expect(r).toBe(left);
  });

  it('converges for documents mixing modify/insert/delete and EOF differences', () => {
    const left = 'header\nline one\nline two old\nline three\n\nfooter\n';
    const right = 'HEADER\nline one\nnew inserted\nline two new\nline three\nfooter';
    expectConverges(left, right, 'left-to-right');
    expectConverges(left, right, 'right-to-left');
  });

  it('converges for ignore options as well', () => {
    const left = 'Hello  World\nline two\nfoo\n';
    const right = 'hello world\nline two changed\nbar\n';
    const options: DiffOptions = { ignoreCase: true, ignoreWhitespace: true };
    expectConverges(left, right, 'left-to-right', options);
    expectConverges(left, right, 'right-to-left', options);
  });

  it('clamps out-of-range block indices defensively', () => {
    const left = 'a\nb\nc\n';
    const right = 'a\nB\nc\n';
    const block = computeDiff(left, right).blocks[0];
    const wild = { ...block, leftStart: 99, leftEnd: 120, rightStart: 99, rightEnd: 120 };
    const result = applyBlockCopy(left, right, wild, 'left-to-right');
    expect(typeof result.leftText).toBe('string');
    expect(typeof result.rightText).toBe('string');
    expect(result.leftText).toBe(left);
    // Both ranges clamp to the end of the document, which is an empty splice.
    expect(result.rightText).toBe(right);

    // A stale block from another document must not throw.
    const stale = { ...block, leftStart: 2, leftEnd: 3, rightStart: 2, rightEnd: 3 };
    expect(() => applyBlockCopy('x\ny\n', 'x\nz\n', stale, 'right-to-left')).not.toThrow();
  });

  it('throws for an unsupported direction', () => {
    const block = computeDiff('a\n', 'b\n').blocks[0];
    expect(() => applyBlockCopy('a\n', 'b\n', block, 'sideways' as unknown as CopyDirection)).toThrow(/direction/i);
  });

  it('returns new strings and leaves the original inputs unchanged', () => {
    const left = 'a\nb\n';
    const right = 'a\nB\n';
    const block = computeDiff(left, right).blocks[0];
    const result = applyBlockCopy(left, right, block, 'left-to-right');
    expect(left).toBe('a\nb\n');
    expect(right).toBe('a\nB\n');
    expect(result).toEqual({ leftText: 'a\nb\n', rightText: 'a\nb\n' });
  });
});
