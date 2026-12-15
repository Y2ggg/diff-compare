import { describe, expect, it } from 'vitest';
import {
  computeDiff,
  countLines,
  DEFAULT_DIFF_OPTIONS,
  normalizeEditedText,
  serializeLines,
  splitTextLines,
} from '../../src/lib';
import type { DiffOptions, DiffResult, DiffRowKind } from '../../src/shared/model';

const OPTIONS: DiffOptions = DEFAULT_DIFF_OPTIONS;
const IGNORE_CASE: DiffOptions = { ignoreCase: true, ignoreWhitespace: false };
const IGNORE_WS: DiffOptions = { ignoreCase: false, ignoreWhitespace: true };
const IGNORE_BOTH: DiffOptions = { ignoreCase: true, ignoreWhitespace: true };

/**
 * Full structural invariant check for a DiffResult against its inputs.
 * Returns a list of human readable problems (empty when valid).
 */
function diffProblems(leftText: string, rightText: string, result: DiffResult): string[] {
  const problems: string[] = [];
  const left = splitTextLines(leftText);
  const right = splitTextLines(rightText);
  const seenIds = new Set<string>();
  let li = 0;
  let ri = 0;
  let lastBlock = -1;

  for (let rowIndex = 0; rowIndex < result.rows.length; rowIndex++) {
    const row = result.rows[rowIndex];
    if (!row.id || seenIds.has(row.id)) problems.push(`row ${rowIndex}: invalid/duplicate id ${row.id}`);
    seenIds.add(row.id);

    if (row.kind === 'equal' || row.kind === 'modified') {
      if (!row.left || !row.right) problems.push(`row ${rowIndex}: ${row.kind} needs both cells`);
    } else if (row.kind === 'deleted') {
      if (!row.left || row.right !== null) problems.push(`row ${rowIndex}: deleted cells wrong`);
    } else if (row.kind === 'inserted') {
      if (row.left !== null || !row.right) problems.push(`row ${rowIndex}: inserted cells wrong`);
    } else if (row.kind === 'eof') {
      if (row.left !== null || row.right !== null || !row.eof) {
        problems.push(`row ${rowIndex}: eof row must have null cells and eof info`);
      }
    }

    if (row.kind === 'equal') {
      if (row.blockIndex !== null) problems.push(`row ${rowIndex}: equal row has blockIndex`);
    } else {
      if (row.blockIndex === null) {
        problems.push(`row ${rowIndex}: non-equal ${row.kind} row has no blockIndex`);
      } else {
        const block = result.blocks[row.blockIndex];
        if (!block || rowIndex < block.rowStart || rowIndex >= block.rowEnd) {
          problems.push(`row ${rowIndex}: blockIndex ${row.blockIndex} not pointing at containing block`);
        }
        if (row.blockIndex < lastBlock) problems.push(`row ${rowIndex}: blockIndex went backwards`);
        lastBlock = row.blockIndex;
      }
    }

    if (row.left) {
      if (row.left.lineNo !== li + 1) problems.push(`row ${rowIndex}: left lineNo ${row.left.lineNo} != ${li + 1}`);
      if (row.left.text !== left.lines[li]) problems.push(`row ${rowIndex}: left text mismatch`);
      li++;
    }
    if (row.right) {
      if (row.right.lineNo !== ri + 1) problems.push(`row ${rowIndex}: right lineNo ${row.right.lineNo} != ${ri + 1}`);
      if (row.right.text !== right.lines[ri]) problems.push(`row ${rowIndex}: right text mismatch`);
      ri++;
    }

    for (const [side, cell] of [
      ['left', row.left],
      ['right', row.right],
    ] as const) {
      if (!cell) continue;
      const joined = cell.segments.map((segment) => segment.text).join('');
      if (joined !== cell.text) {
        problems.push(`row ${rowIndex} ${side}: segments join ${JSON.stringify(joined)} != ${JSON.stringify(cell.text)}`);
      }
      for (let s = 1; s < cell.segments.length; s++) {
        if (cell.segments[s].type === cell.segments[s - 1].type) {
          problems.push(`row ${rowIndex} ${side}: adjacent segments not merged`);
        }
      }
      if (cell.segments.some((segment) => segment.text === '')) {
        problems.push(`row ${rowIndex} ${side}: empty segment`);
      }
      if (side === 'left' && cell.segments.some((segment) => segment.type === 'insert')) {
        problems.push(`row ${rowIndex}: left cell contains insert segment`);
      }
      if (side === 'right' && cell.segments.some((segment) => segment.type === 'delete')) {
        problems.push(`row ${rowIndex}: right cell contains delete segment`);
      }
      if (row.kind === 'equal' && cell.segments.some((segment) => segment.type !== 'equal')) {
        problems.push(`row ${rowIndex}: equal row has highlighted segment`);
      }
      if (row.kind === 'deleted' && cell.segments.some((segment) => segment.type !== 'delete')) {
        problems.push(`row ${rowIndex}: deleted row segments must be delete`);
      }
      if (row.kind === 'inserted' && cell.segments.some((segment) => segment.type !== 'insert')) {
        problems.push(`row ${rowIndex}: inserted row segments must be insert`);
      }
    }
  }

  if (li !== left.lines.length) problems.push(`left coverage ${li}/${left.lines.length}`);
  if (ri !== right.lines.length) problems.push(`right coverage ${ri}/${right.lines.length}`);

  let rowCursor = 0;
  for (let bi = 0; bi < result.blocks.length; bi++) {
    const block = result.blocks[bi];
    if (block.index !== bi) problems.push(`block ${bi}: index ${block.index}`);
    if (block.rowStart < rowCursor) problems.push(`block ${bi}: overlaps previous block`);
    if (block.rowEnd <= block.rowStart) problems.push(`block ${bi}: empty row range`);
    if (block.rowEnd > result.rows.length) problems.push(`block ${bi}: rowEnd out of range`);
    for (let r = block.rowStart; r < block.rowEnd; r++) {
      if (result.rows[r].blockIndex !== bi) problems.push(`block ${bi}: row ${r} backlink wrong`);
      if (result.rows[r].kind === 'equal') problems.push(`block ${bi}: contains equal row`);
    }
    rowCursor = Math.max(rowCursor, block.rowEnd);

    if (block.leftCount !== block.leftEnd - block.leftStart) problems.push(`block ${bi}: leftCount mismatch`);
    if (block.rightCount !== block.rightEnd - block.rightStart) problems.push(`block ${bi}: rightCount mismatch`);
    if (block.leftStart > block.leftEnd || block.leftEnd > left.lines.length) {
      problems.push(`block ${bi}: left range invalid`);
    }
    if (block.rightStart > block.rightEnd || block.rightEnd > right.lines.length) {
      problems.push(`block ${bi}: right range invalid`);
    }

    if (block.kind === 'eof') {
      if (block.rowEnd - block.rowStart !== 1) problems.push(`block ${bi}: eof block must cover one row`);
      if (block.leftCount !== 0 || block.rightCount !== 0) problems.push(`block ${bi}: eof counts must be 0`);
      if (block.leftLineStart !== null || block.rightLineStart !== null) {
        problems.push(`block ${bi}: eof line starts must be null`);
      }
      if (!block.eof) problems.push(`block ${bi}: eof info missing`);
    } else {
      const expectedKind = block.leftCount > 0 && block.rightCount > 0 ? 'modify' : block.leftCount > 0 ? 'delete' : 'insert';
      if (block.kind !== expectedKind) problems.push(`block ${bi}: kind ${block.kind} expected ${expectedKind}`);
      if (block.leftCount > 0 && block.leftLineStart !== block.leftStart + 1) {
        problems.push(`block ${bi}: leftLineStart wrong`);
      }
      if (block.leftCount === 0 && block.leftLineStart !== null) problems.push(`block ${bi}: leftLineStart should be null`);
      if (block.rightCount > 0 && block.rightLineStart !== block.rightStart + 1) {
        problems.push(`block ${bi}: rightLineStart wrong`);
      }
      if (block.rightCount === 0 && block.rightLineStart !== null) {
        problems.push(`block ${bi}: rightLineStart should be null`);
      }
      if (block.leftCount > 0 && block.leftPreview === '') problems.push(`block ${bi}: empty left preview`);
      if (block.rightCount > 0 && block.rightPreview === '') problems.push(`block ${bi}: empty right preview`);
    }
  }

  // Uncovered rows must all be equal (and equal rows must be outside blocks).
  const coveredByBlock = new Set<number>();
  for (const block of result.blocks) {
    for (let r = block.rowStart; r < block.rowEnd; r++) coveredByBlock.add(r);
  }
  for (let r = 0; r < result.rows.length; r++) {
    if (result.rows[r].kind !== 'equal' && !coveredByBlock.has(r)) {
      problems.push(`row ${r}: non-equal row not covered by any block`);
    }
    if (result.rows[r].kind === 'equal' && coveredByBlock.has(r)) {
      problems.push(`row ${r}: equal row covered by a block`);
    }
  }

  // Stats consistency.
  const s = result.stats;
  const counts: Record<Exclude<DiffRowKind, 'eof'>, number> = { equal: 0, modified: 0, deleted: 0, inserted: 0 };
  for (const row of result.rows) {
    if (row.kind !== 'eof') counts[row.kind]++;
  }
  if (s.blocks !== result.blocks.length) problems.push('stats.blocks mismatch');
  if (s.equal !== counts.equal) problems.push('stats.equal mismatch');
  if (s.modified !== counts.modified) problems.push('stats.modified mismatch');
  if (s.removed !== counts.deleted) problems.push('stats.removed mismatch');
  if (s.added !== counts.inserted) problems.push('stats.added mismatch');
  if (s.totalRows !== result.rows.length) problems.push('stats.totalRows mismatch');
  if (s.leftLines !== left.lines.length) problems.push('stats.leftLines mismatch');
  if (s.rightLines !== right.lines.length) problems.push('stats.rightLines mismatch');
  if (s.eofChanged !== (left.trailingNewline !== right.trailingNewline)) problems.push('stats.eofChanged mismatch');
  const denominator = left.lines.length + right.lines.length;
  const similarity = denominator === 0 ? 1 : (counts.equal * 2 + counts.modified) / denominator;
  if (Math.abs(s.similarity - similarity) > 1e-12) problems.push('stats.similarity mismatch');
  if (s.similarity < 0 || s.similarity > 1) problems.push('stats.similarity out of range');

  // Options echoed.
  if (typeof result.options.ignoreCase !== 'boolean' || typeof result.options.ignoreWhitespace !== 'boolean') {
    problems.push('result.options not resolved');
  }
  return problems;
}

function expectValid(leftText: string, rightText: string, options: DiffOptions = OPTIONS): DiffResult {
  const result = computeDiff(leftText, rightText, options);
  expect(diffProblems(leftText, rightText, result)).toEqual([]);
  return result;
}

function kinds(result: DiffResult): DiffRowKind[] {
  return result.rows.map((row) => row.kind);
}

describe('text helpers', () => {
  it('countLines counts logical lines the way editors do', () => {
    expect(countLines('')).toBe(0);
    expect(countLines('a')).toBe(1);
    expect(countLines('a\n')).toBe(1);
    expect(countLines('a\nb')).toBe(2);
    expect(countLines('a\nb\n')).toBe(2);
    expect(countLines('\n')).toBe(1);
    expect(countLines('\n\n')).toBe(2);
    expect(countLines('a\n\n')).toBe(2);
    expect(countLines('a\n\nb')).toBe(3);
    expect(countLines('a\nb\nc\nd')).toBe(4);
  });

  it('splitTextLines / serializeLines round-trip', () => {
    const samples = ['', 'a', 'a\n', 'a\nb', 'a\nb\n', '\n', '\n\n', 'a\n\n', 'a\n\nb', '  \n\t\n', '中文\n第二行'];
    for (const sample of samples) {
      const parsed = splitTextLines(sample);
      expect(serializeLines(parsed.lines, parsed.trailingNewline)).toBe(sample);
    }
    expect(splitTextLines('')).toEqual({ lines: [], trailingNewline: false });
    expect(splitTextLines('a\n')).toEqual({ lines: ['a'], trailingNewline: true });
    expect(splitTextLines('\n')).toEqual({ lines: [''], trailingNewline: true });
    expect(splitTextLines('a\nb')).toEqual({ lines: ['a', 'b'], trailingNewline: false });
    // Canonical handling of the non-representable shapes.
    expect(serializeLines([], true)).toBe('\n');
    expect(serializeLines([''], false)).toBe('\n');
    expect(serializeLines(['a', ''], false)).toBe('a\n\n');
    expect(serializeLines([], false)).toBe('');
  });

  it('normalizeEditedText normalizes CRLF/CR to LF and detects the dominant EOL', () => {
    expect(normalizeEditedText('a\r\nb\r\n')).toEqual({ text: 'a\nb\n', eol: '\r\n' });
    expect(normalizeEditedText('a\r\nb\r\nc')).toEqual({ text: 'a\nb\nc', eol: '\r\n' });
    expect(normalizeEditedText('a\nb\n')).toEqual({ text: 'a\nb\n', eol: '\n' });
    expect(normalizeEditedText('a\rb\rc')).toEqual({ text: 'a\nb\nc', eol: '\r' });
    expect(normalizeEditedText('')).toEqual({ text: '', eol: '\n' });
    expect(normalizeEditedText('single line')).toEqual({ text: 'single line', eol: '\n' });
    // Dominant wins.
    expect(normalizeEditedText('a\r\nb\nc\r\n').eol).toBe('\r\n');
    expect(normalizeEditedText('a\nb\r\nc\n').eol).toBe('\n');
    // Ties go to the first line ending seen.
    expect(normalizeEditedText('a\r\nb\n').eol).toBe('\r\n');
    expect(normalizeEditedText('a\nb\r\n').eol).toBe('\n');
    // Trailing newline preserved during normalization.
    expect(normalizeEditedText('x\r\n').text).toBe('x\n');
  });
});

describe('computeDiff — identical and empty inputs', () => {
  it('reports identical non-empty files as all-equal rows with no blocks', () => {
    const left = 'alpha\nbeta\n中文行\n';
    const result = expectValid(left, left);
    expect(result.blocks).toEqual([]);
    expect(result.stats).toMatchObject({
      blocks: 0,
      added: 0,
      removed: 0,
      modified: 0,
      equal: 3,
      eofChanged: false,
      leftLines: 3,
      rightLines: 3,
      totalRows: 3,
      similarity: 1,
    });
    expect(kinds(result)).toEqual(['equal', 'equal', 'equal']);
    expect(result.rows[2].left).toEqual({
      lineNo: 3,
      text: '中文行',
      segments: [{ type: 'equal', text: '中文行' }],
    });
    expect(result.rows[2].right?.lineNo).toBe(3);
    expect(result.rows.every((row) => row.blockIndex === null)).toBe(true);
    expect(result.rows.map((row) => row.id)).toEqual(['row-0', 'row-1', 'row-2']);
  });

  it('handles both files empty', () => {
    const result = expectValid('', '');
    expect(result.rows).toEqual([]);
    expect(result.blocks).toEqual([]);
    expect(result.stats).toEqual({
      blocks: 0,
      added: 0,
      removed: 0,
      modified: 0,
      equal: 0,
      eofChanged: false,
      leftLines: 0,
      rightLines: 0,
      totalRows: 0,
      similarity: 1,
    });
  });

  it('handles identical content that is only blank lines', () => {
    const text = '\n\n';
    const result = expectValid(text, text);
    expect(kinds(result)).toEqual(['equal', 'equal']);
    expect(result.stats.equal).toBe(2);
    expect(result.stats.similarity).toBe(1);
    expect(result.rows[0].left?.segments).toEqual([]);
  });
});

describe('computeDiff — insertions, deletions and modifications', () => {
  it('detects a single inserted line in the middle', () => {
    const result = expectValid('a\nb\nc\n', 'a\nb\nNEW\nc\n');
    expect(kinds(result)).toEqual(['equal', 'equal', 'inserted', 'equal']);
    expect(result.blocks).toHaveLength(1);
    expect(result.blocks[0]).toMatchObject({
      index: 0,
      kind: 'insert',
      rowStart: 2,
      rowEnd: 3,
      leftStart: 2,
      leftEnd: 2,
      rightStart: 2,
      rightEnd: 3,
      leftLineStart: null,
      rightLineStart: 3,
      leftCount: 0,
      rightCount: 1,
      leftPreview: '',
      rightPreview: 'NEW',
    });
    const row = result.rows[2];
    expect(row.left).toBeNull();
    expect(row.right).toEqual({ lineNo: 3, text: 'NEW', segments: [{ type: 'insert', text: 'NEW' }] });
    expect(row.blockIndex).toBe(0);
    expect(result.stats).toMatchObject({ blocks: 1, added: 1, removed: 0, modified: 0, equal: 3, similarity: 6 / 7 });
  });

  it('detects a single deleted line in the middle', () => {
    const result = expectValid('a\nb\nc\n', 'a\nc\n');
    expect(kinds(result)).toEqual(['equal', 'deleted', 'equal']);
    expect(result.blocks[0]).toMatchObject({
      kind: 'delete',
      rowStart: 1,
      rowEnd: 2,
      leftStart: 1,
      leftEnd: 2,
      rightStart: 1,
      rightEnd: 1,
      leftLineStart: 2,
      rightLineStart: null,
      leftCount: 1,
      rightCount: 0,
      leftPreview: 'b',
      rightPreview: '',
    });
    expect(result.rows[1].left).toEqual({ lineNo: 2, text: 'b', segments: [{ type: 'delete', text: 'b' }] });
    expect(result.rows[1].right).toBeNull();
    expect(result.stats).toMatchObject({ blocks: 1, added: 0, removed: 1, modified: 0, equal: 2 });
  });

  it('pairs a changed line as modified and produces inline segments', () => {
    const result = expectValid('hello world\n', 'hello brave world\n');
    expect(kinds(result)).toEqual(['modified']);
    expect(result.blocks[0]).toMatchObject({
      kind: 'modify',
      rowStart: 0,
      rowEnd: 1,
      leftStart: 0,
      leftEnd: 1,
      rightStart: 0,
      rightEnd: 1,
      leftLineStart: 1,
      rightLineStart: 1,
      leftCount: 1,
      rightCount: 1,
      leftPreview: 'hello world',
      rightPreview: 'hello brave world',
    });
    const row = result.rows[0];
    expect(row.left?.segments).toEqual([{ type: 'equal', text: 'hello world' }]);
    expect(row.right?.segments).toEqual([
      { type: 'equal', text: 'hello ' },
      { type: 'insert', text: 'brave ' },
      { type: 'equal', text: 'world' },
    ]);
    expect(result.stats).toMatchObject({ blocks: 1, added: 0, removed: 0, modified: 1, equal: 0, similarity: 0.5 });
  });

  it('pairs multiple similar lines into modified rows', () => {
    const left = 'alpha one\nbeta two\n';
    const right = 'alpha one changed\nbeta two changed\n';
    const result = expectValid(left, right);
    expect(kinds(result)).toEqual(['modified', 'modified']);
    expect(result.blocks).toHaveLength(1);
    expect(result.blocks[0].kind).toBe('modify');
    expect(result.rows.map((row) => row.left?.lineNo)).toEqual([1, 2]);
    expect(result.rows.map((row) => row.right?.lineNo)).toEqual([1, 2]);
    expect(result.stats).toMatchObject({ blocks: 1, added: 0, removed: 0, modified: 2, equal: 0, similarity: 0.5 });
    // "alpha one" -> "alpha one changed": only an insertion on the right.
    expect(result.rows[0].left?.segments).toEqual([{ type: 'equal', text: 'alpha one' }]);
    expect(result.rows[0].right?.segments).toEqual([
      { type: 'equal', text: 'alpha one' },
      { type: 'insert', text: ' changed' },
    ]);
  });

  it('aligns replacements mixed with an inserted line', () => {
    const left = 'alpha one\nbeta two\ngamma three\n';
    const right = 'alpha one changed\ninserted first\nbeta two changed\ngamma three changed\n';
    const result = expectValid(left, right);
    expect(kinds(result)).toEqual(['modified', 'inserted', 'modified', 'modified']);
    expect(result.blocks).toHaveLength(1);
    expect(result.blocks[0]).toMatchObject({ kind: 'modify', leftCount: 3, rightCount: 4 });
    expect(result.rows[0].left?.text).toBe('alpha one');
    expect(result.rows[0].right?.text).toBe('alpha one changed');
    expect(result.rows[1].left).toBeNull();
    expect(result.rows[1].right?.text).toBe('inserted first');
    expect(result.rows[1].right?.lineNo).toBe(2);
    expect(result.rows[2].left?.lineNo).toBe(2);
    expect(result.rows[2].right?.lineNo).toBe(3);
    expect(result.rows[3].left?.text).toBe('gamma three');
    expect(result.rows[3].right?.lineNo).toBe(4);
    expect(result.stats).toMatchObject({ blocks: 1, added: 1, removed: 0, modified: 3, equal: 0 });
  });

  it('aligns replacements mixed with a deleted line', () => {
    const left = 'alpha one\nold extra line\nbeta two\ngamma three\n';
    const right = 'alpha one changed\nbeta two changed\ngamma three changed\n';
    const result = expectValid(left, right);
    expect(kinds(result)).toEqual(['modified', 'deleted', 'modified', 'modified']);
    expect(result.blocks).toHaveLength(1);
    expect(result.blocks[0]).toMatchObject({ kind: 'modify', leftCount: 4, rightCount: 3 });
    expect(result.rows[1].left?.text).toBe('old extra line');
    expect(result.rows[1].left?.lineNo).toBe(2);
    expect(result.rows[1].right).toBeNull();
    expect(result.rows[2].left?.lineNo).toBe(3);
    expect(result.rows[2].right?.lineNo).toBe(2);
    expect(result.stats).toMatchObject({ blocks: 1, added: 0, removed: 1, modified: 3, equal: 0 });
  });

  it('leaves trailing added line unpaired', () => {
    const result = expectValid('alpha one\nbeta two\n', 'alpha one changed\nbeta two changed\nextra new line\n');
    expect(kinds(result)).toEqual(['modified', 'modified', 'inserted']);
    expect(result.rows[2].right?.text).toBe('extra new line');
    expect(result.rows[2].right?.lineNo).toBe(3);
    expect(result.stats).toMatchObject({ added: 1, removed: 0, modified: 2 });
  });

  it('leaves trailing deleted line unpaired', () => {
    const result = expectValid('alpha one\nbeta two\nextra old line\n', 'alpha one changed\nbeta two changed\n');
    expect(kinds(result)).toEqual(['modified', 'modified', 'deleted']);
    expect(result.rows[2].left?.text).toBe('extra old line');
    expect(result.rows[2].left?.lineNo).toBe(3);
    expect(result.stats).toMatchObject({ added: 0, removed: 1, modified: 2 });
  });

  it('pairs a single replaced line even when the texts are unrelated', () => {
    const left = 'keep this line\nold totally\nanother same\n';
    const right = 'keep this line\nnew completely\nanother same\n';
    const result = expectValid(left, right);
    expect(kinds(result)).toEqual(['equal', 'modified', 'equal']);
    expect(result.blocks).toHaveLength(1);
    expect(result.blocks[0].kind).toBe('modify');
    expect(result.rows[1].left?.text).toBe('old totally');
    expect(result.rows[1].right?.text).toBe('new completely');
    expect(result.stats).toMatchObject({ added: 0, removed: 0, modified: 1, equal: 2 });
  });

  it('is deterministic for repeated lines', () => {
    const left = 'a\nb\na\n';
    const right = 'a\na\nb\n';
    const result = expectValid(left, right);
    const again = computeDiff(left, right, OPTIONS);
    expect(again).toEqual(result);
    expect(result.stats).toMatchObject({ equal: 2, removed: 1, added: 1, modified: 0, blocks: 2 });
    expect(kinds(result)).toEqual(['equal', 'deleted', 'equal', 'inserted']);
  });

  it('handles multiple scattered blocks with correct ranges', () => {
    const left = ['l1', 'l2', 'l3', 'l4', 'l5', 'l6', 'l7', 'l8', 'l9', 'l10'].join('\n') + '\n';
    const right = ['l1', 'L2 changed', 'l3', 'l4', 'new line', 'l5', 'l6', 'l7', 'l9', 'l10'].join('\n') + '\n';
    const result = expectValid(left, right);
    expect(result.stats.blocks).toBe(3);
    expect(result.blocks.map((block) => block.kind)).toEqual(['modify', 'insert', 'delete']);
    expect(result.blocks.map((block) => [block.leftStart, block.leftEnd, block.rightStart, block.rightEnd])).toEqual([
      [1, 2, 1, 2],
      [4, 4, 4, 5],
      [7, 8, 8, 8],
    ]);
    expect(result.blocks.map((block) => block.rowStart)).toEqual([1, 4, 8]);
    expect(result.blocks.map((block) => block.rowEnd)).toEqual([2, 5, 9]);
  });
});

describe('computeDiff — one side empty', () => {
  it('inserts all right lines into an empty left file', () => {
    const result = expectValid('', 'alpha\nbeta');
    expect(kinds(result)).toEqual(['inserted', 'inserted']);
    expect(result.blocks).toHaveLength(1);
    expect(result.blocks[0]).toMatchObject({
      kind: 'insert',
      leftStart: 0,
      leftEnd: 0,
      rightStart: 0,
      rightEnd: 2,
      leftLineStart: null,
      rightLineStart: 1,
      leftCount: 0,
      rightCount: 2,
    });
    expect(result.rows.map((row) => row.right?.lineNo)).toEqual([1, 2]);
    expect(result.stats).toMatchObject({
      blocks: 1,
      added: 2,
      removed: 0,
      modified: 0,
      equal: 0,
      eofChanged: false,
      leftLines: 0,
      rightLines: 2,
      totalRows: 2,
      similarity: 0,
    });
  });

  it('deletes all left lines into an empty right file (no trailing newlines)', () => {
    const result = expectValid('alpha\nbeta', '');
    expect(kinds(result)).toEqual(['deleted', 'deleted']);
    expect(result.blocks).toHaveLength(1);
    expect(result.blocks[0]).toMatchObject({
      kind: 'delete',
      leftStart: 0,
      leftEnd: 2,
      rightStart: 0,
      rightEnd: 0,
      leftLineStart: 1,
      rightLineStart: null,
      leftCount: 2,
      rightCount: 0,
    });
    expect(result.stats).toMatchObject({
      blocks: 1,
      added: 0,
      removed: 2,
      eofChanged: false,
      leftLines: 2,
      rightLines: 0,
      totalRows: 2,
      similarity: 0,
    });
  });

  it('adds an EOF block when the non-empty side ends with a newline', () => {
    const result = expectValid('', 'alpha\n');
    expect(kinds(result)).toEqual(['inserted', 'eof']);
    expect(result.blocks.map((block) => block.kind)).toEqual(['insert', 'eof']);
    expect(result.stats).toMatchObject({ blocks: 2, added: 1, eofChanged: true, similarity: 0 });
    expect(result.blocks[1].eof).toEqual({ left: false, right: true });
  });

  it('adds an EOF block when the empty side has no newline but the deleted side does', () => {
    const result = expectValid('alpha\n', '');
    expect(kinds(result)).toEqual(['deleted', 'eof']);
    expect(result.blocks.map((block) => block.kind)).toEqual(['delete', 'eof']);
    expect(result.stats).toMatchObject({ blocks: 2, removed: 1, eofChanged: true, similarity: 0 });
    expect(result.blocks[1].eof).toEqual({ left: true, right: false });
  });

  it('treats a newline-only file as a single empty line', () => {
    const leftEmptyRightNewline = expectValid('', '\n');
    expect(kinds(leftEmptyRightNewline)).toEqual(['inserted', 'eof']);
    expect(leftEmptyRightNewline.rows[0].right).toEqual({ lineNo: 1, text: '', segments: [] });
    expect(leftEmptyRightNewline.blocks[0].rightCount).toBe(1);
    expect(leftEmptyRightNewline.stats).toMatchObject({ added: 1, eofChanged: true, rightLines: 1 });

    const leftNewlineRightEmpty = expectValid('\n', '');
    expect(kinds(leftNewlineRightEmpty)).toEqual(['deleted', 'eof']);
    expect(leftNewlineRightEmpty.rows[0].left).toEqual({ lineNo: 1, text: '', segments: [] });
    expect(leftNewlineRightEmpty.stats).toMatchObject({ removed: 1, eofChanged: true, leftLines: 1 });
  });
});

describe('computeDiff — EOF trailing newline handling', () => {
  it('reports no EOF block when both files end the same way', () => {
    const noEol = expectValid('a\nb', 'a\nB');
    expect(noEol.stats.eofChanged).toBe(false);
    expect(noEol.blocks.map((block) => block.kind)).toEqual(['modify']);
    expect(kinds(noEol)).toEqual(['equal', 'modified']);

    const eol = expectValid('a\nb\n', 'a\nB\n');
    expect(eol.stats.eofChanged).toBe(false);
    expect(eol.blocks.map((block) => block.kind)).toEqual(['modify']);
    expect(kinds(eol)).toEqual(['equal', 'modified']);
  });

  it('reports an EOF-only block when just the trailing newline differs (left with EOL)', () => {
    const left = 'line one\nline two\n';
    const right = 'line one\nline two';
    const result = expectValid(left, right);
    expect(kinds(result)).toEqual(['equal', 'equal', 'eof']);
    expect(result.blocks).toHaveLength(1);
    expect(result.blocks[0]).toEqual({
      index: 0,
      kind: 'eof',
      rowStart: 2,
      rowEnd: 3,
      leftStart: 2,
      leftEnd: 2,
      rightStart: 2,
      rightEnd: 2,
      leftLineStart: null,
      rightLineStart: null,
      leftCount: 0,
      rightCount: 0,
      leftPreview: '文件末尾有换行',
      rightPreview: '文件末尾无换行',
      eof: { left: true, right: false },
    });
    const row = result.rows[2];
    expect(row).toEqual({
      id: 'row-2',
      kind: 'eof',
      left: null,
      right: null,
      blockIndex: 0,
      eof: { left: true, right: false },
    });
    expect(result.stats).toMatchObject({
      blocks: 1,
      added: 0,
      removed: 0,
      modified: 0,
      equal: 2,
      eofChanged: true,
      leftLines: 2,
      rightLines: 2,
      totalRows: 3,
      similarity: 1,
    });
  });

  it('reports an EOF-only block when left lacks the trailing newline', () => {
    const result = expectValid('line one\nline two', 'line one\nline two\n');
    expect(result.blocks).toHaveLength(1);
    expect(result.blocks[0]).toMatchObject({
      kind: 'eof',
      leftPreview: '文件末尾无换行',
      rightPreview: '文件末尾有换行',
      eof: { left: false, right: true },
    });
    expect(result.rows[2].eof).toEqual({ left: false, right: true });
    expect(result.rows[2].blockIndex).toBe(0);
  });

  it('combines a content block and an EOF block when both differ', () => {
    const result = expectValid('alpha\nbeta', 'alpha\nbeta changed\n');
    expect(kinds(result)).toEqual(['equal', 'modified', 'eof']);
    expect(result.blocks.map((block) => block.kind)).toEqual(['modify', 'eof']);
    expect(result.blocks[0]).toMatchObject({ rowStart: 1, rowEnd: 2, leftStart: 1, leftEnd: 2, rightStart: 1, rightEnd: 2 });
    expect(result.blocks[1]).toMatchObject({
      rowStart: 2,
      rowEnd: 3,
      leftStart: 2,
      leftEnd: 2,
      rightStart: 2,
      rightEnd: 2,
      eof: { left: false, right: true },
    });
    expect(result.stats).toMatchObject({
      blocks: 2,
      added: 0,
      removed: 0,
      modified: 1,
      equal: 1,
      eofChanged: true,
      totalRows: 3,
      similarity: 0.75,
    });
  });

  it('reports an EOF row even for a single changed line', () => {
    const result = expectValid('a', 'b\n');
    expect(kinds(result)).toEqual(['modified', 'eof']);
    expect(result.blocks.map((block) => block.kind)).toEqual(['modify', 'eof']);
    expect(result.stats).toMatchObject({ blocks: 2, modified: 1, eofChanged: true, similarity: 0.5 });
  });

  it('does not report an EOF block for identical no-newline files', () => {
    const result = expectValid('alpha\nbeta', 'alpha\nbeta');
    expect(result.blocks).toEqual([]);
    expect(result.stats.eofChanged).toBe(false);
    expect(result.stats.equal).toBe(2);
  });
});

describe('computeDiff — options', () => {
  it('exposes default options and resolves partial options', () => {
    expect(DEFAULT_DIFF_OPTIONS).toEqual({ ignoreCase: false, ignoreWhitespace: false });
    const defaults = computeDiff('Hello', 'hello');
    expect(defaults.options).toEqual({ ignoreCase: false, ignoreWhitespace: false });
    expect(defaults.blocks).toHaveLength(1);
    const partial = computeDiff('Hello', 'hello', { ignoreCase: true });
    expect(partial.options).toEqual({ ignoreCase: true, ignoreWhitespace: false });
    expect(partial.blocks).toEqual([]);
    const emptyOptions = computeDiff('Hello', 'hello', {});
    expect(emptyOptions.options).toEqual({ ignoreCase: false, ignoreWhitespace: false });
  });

  it('ignoreCase treats case-only differences as equal and keeps raw texts, with no blocks or stats', () => {
    const left = 'Hello World\nSame Line\n';
    const right = 'hello world\nSame Line\n';
    const result = expectValid(left, right, IGNORE_CASE);
    expect(result.blocks).toEqual([]);
    expect(kinds(result)).toEqual(['equal', 'equal']);
    expect(result.rows[0].left?.text).toBe('Hello World');
    expect(result.rows[0].right?.text).toBe('hello world');
    expect(result.rows[0].left?.segments).toEqual([{ type: 'equal', text: 'Hello World' }]);
    expect(result.stats).toMatchObject({ blocks: 0, added: 0, removed: 0, modified: 0, equal: 2, similarity: 1 });
  });

  it('ignoreCase still detects real changes and does not highlight case-only differences inline', () => {
    const left = 'Hello World\nfoo\n';
    const right = 'HELLO Brave World\nbar\n';
    const result = expectValid(left, right, IGNORE_CASE);
    expect(result.blocks).toHaveLength(1);
    expect(kinds(result)).toEqual(['modified', 'modified']);
    // First line is paired; case-only "Hello" vs "HELLO" is not highlighted.
    expect(result.rows[0].left?.segments).toEqual([{ type: 'equal', text: 'Hello World' }]);
    expect(result.rows[0].right?.segments).toEqual([
      { type: 'equal', text: 'HELLO ' },
      { type: 'insert', text: 'Brave ' },
      { type: 'equal', text: 'World' },
    ]);
    expect(result.stats).toMatchObject({ blocks: 1, modified: 2, equal: 0 });
  });

  it('ignoreCase treats case variants as equal context inside a modified block', () => {
    const left = 'Header\nold value\nFooter\n';
    const right = 'HEADER\nnew value\nfooter\n';
    const result = expectValid(left, right, IGNORE_CASE);
    expect(kinds(result)).toEqual(['equal', 'modified', 'equal']);
    expect(result.blocks).toHaveLength(1);
    expect(result.rows[1].left?.text).toBe('old value');
    expect(result.rows[1].right?.text).toBe('new value');
  });

  it('ignoreWhitespace trims and collapses whitespace for equality', () => {
    const left = '  a  b\tc  \nfoo\n';
    const right = 'a b c\nfoo\n';
    const result = expectValid(left, right, IGNORE_WS);
    expect(result.blocks).toEqual([]);
    expect(result.stats.equal).toBe(2);
    expect(result.rows[0].left?.text).toBe('  a  b\tc  ');
    expect(result.rows[0].right?.text).toBe('a b c');
  });

  it('ignoreWhitespace detects real changes and does not highlight whitespace-only differences inline', () => {
    const left = 'a  b c\nkeep\n';
    const right = 'a b d\nkeep\n';
    const result = expectValid(left, right, IGNORE_WS);
    expect(kinds(result)).toEqual(['modified', 'equal']);
    expect(result.rows[0].left?.segments).toEqual([
      { type: 'equal', text: 'a  b ' },
      { type: 'delete', text: 'c' },
    ]);
    expect(result.rows[0].right?.segments).toEqual([
      { type: 'equal', text: 'a b ' },
      { type: 'insert', text: 'd' },
    ]);
  });

  it('ignoreWhitespace ignores leading/trailing whitespace differences inline', () => {
    const left = '  alpha beta\n';
    const right = 'alpha beta delta\n';
    const result = expectValid(left, right, IGNORE_WS);
    expect(kinds(result)).toEqual(['modified']);
    expect(result.rows[0].left?.segments).toEqual([{ type: 'equal', text: '  alpha beta' }]);
    expect(result.rows[0].right?.segments).toEqual([
      { type: 'equal', text: 'alpha beta' },
      { type: 'insert', text: ' delta' },
    ]);
  });

  it('ignoreCase alone does not ignore whitespace and vice versa', () => {
    const caseOnly = expectValid('Hello', 'hello');
    expect(caseOnly.blocks).toHaveLength(1);
    const wsOnly = expectValid('a  b', 'a b');
    expect(wsOnly.blocks).toHaveLength(1);
    // With both options enabled, both are equal.
    expect(expectValid('a  b', 'A B', IGNORE_BOTH).blocks).toEqual([]);
  });

  it('combines both ignore options', () => {
    const left = 'Hello  World\nfoo\n';
    const right = 'hello world\nFOO\n';
    const result = expectValid(left, right, IGNORE_BOTH);
    expect(result.blocks).toEqual([]);
    expect(result.stats).toMatchObject({ equal: 2, blocks: 0, similarity: 1 });
    expect(result.rows[0].left?.text).toBe('Hello  World');
    expect(result.rows[0].right?.text).toBe('hello world');
  });

  it('ignored differences do not produce blocks or count in stats', () => {
    const left = 'Alpha\nBeta\nGamma\n';
    const right = 'alpha\nBETA\ngamma\n';
    const strict = expectValid(left, right);
    expect(strict.stats.blocks).toBe(1);
    expect(strict.stats.modified).toBe(3);
    expect(strict.stats.equal).toBe(0);

    const ignored = expectValid(left, right, IGNORE_BOTH);
    expect(ignored.stats).toMatchObject({ blocks: 0, modified: 0, equal: 3, added: 0, removed: 0, similarity: 1 });
  });

  it('still reports EOF differences when ignore options are on', () => {
    const result = expectValid('Hello\nWorld\n', 'hello\nworld', IGNORE_BOTH);
    expect(kinds(result)).toEqual(['equal', 'equal', 'eof']);
    expect(result.blocks).toHaveLength(1);
    expect(result.blocks[0].kind).toBe('eof');
    expect(result.stats).toMatchObject({ equal: 2, eofChanged: true, modified: 0 });
  });
});

describe('computeDiff — previews', () => {
  it('truncates long previews to 120 characters with an ellipsis', () => {
    const longLeft = 'x'.repeat(200);
    const longRight = `${'x'.repeat(200)}y`;
    const result = expectValid(`${longLeft}\n`, `${longRight}\n`);
    expect(result.blocks[0].leftPreview).toBe(`${'x'.repeat(120)}…`);
    expect(result.blocks[0].rightPreview).toBe(`${'x'.repeat(120)}…`);
    expect(result.blocks[0].leftPreview).toHaveLength(121);
  });

  it('uses the first non-empty line for previews', () => {
    // Left block starts with an empty line, right starts with "x".
    const first = expectValid('\nold\n', 'x\nnew\n');
    expect(first.blocks).toHaveLength(1);
    expect(first.blocks[0].leftPreview).toBe('old');
    expect(first.blocks[0].rightPreview).toBe('x');

    // Right block starts with an empty line while the left starts with "x".
    const second = expectValid('x\nold\n', '\nnew\n');
    expect(second.blocks).toHaveLength(1);
    expect(second.blocks[0].leftPreview).toBe('x');
    expect(second.blocks[0].rightPreview).toBe('new');

    // A block consisting only of empty lines still gets a readable preview.
    const blank = expectValid('', '\n');
    expect(blank.blocks[0].rightPreview).toBe('（空行）');
  });
});
