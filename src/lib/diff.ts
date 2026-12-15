import { diffArrays } from 'diff';
import type {
  DiffBlock,
  DiffBlockKind,
  DiffOptions,
  DiffResult,
  DiffRow,
  DiffStats,
  EofInfo,
} from '../shared/model';
import { alignLines } from './align';
import { diffInline, wholeLineSegments } from './inline';
import { resolveDiffOptions } from './options';
import { normalizeLine, splitTextLines } from './text';

const PREVIEW_LIMIT = 120;

function makePreview(lines: string[]): string {
  if (lines.length === 0) return '';
  const candidate = lines.find((line) => line.trim() !== '') ?? lines[0];
  if (candidate.trim() === '') return '（空行）';
  const chars = Array.from(candidate);
  if (chars.length > PREVIEW_LIMIT) return `${chars.slice(0, PREVIEW_LIMIT).join('')}…`;
  return candidate;
}

function eofPreview(hasNewline: boolean): string {
  return hasNewline ? '文件末尾有换行' : '文件末尾无换行';
}

/**
 * Compute a full line + inline diff between two LF-normalized texts.
 *
 * Algorithm outline:
 * 1. Split both texts into lines + trailing-newline flags.
 * 2. Run jsdiff's Myers `diffArrays` over normalized line keys so ignore
 *    options are honoured and equal lines anchor the alignment.
 * 3. Each contiguous removed/added region becomes a change block; within the
 *    block, `alignLines` pairs similar lines into `modified` rows (with inline
 *    token diff), while unpaired lines stay `deleted` / `inserted`.
 * 4. A trailing-newline-only difference adds a final `eof` block/row.
 *
 * The result satisfies the invariants documented in `src/shared/model.ts`:
 * rows are ordered, each source line appears exactly once, `blockIndex` links
 * rows to blocks, and `segments.map(s => s.text).join('') === cell.text`.
 */
export function computeDiff(
  leftText: string,
  rightText: string,
  options?: Partial<DiffOptions>,
): DiffResult {
  const opts = resolveDiffOptions(options);
  const left = splitTextLines(leftText ?? '');
  const right = splitTextLines(rightText ?? '');

  const leftKeys = left.lines.map((line) => normalizeLine(line, opts));
  const rightKeys = right.lines.map((line) => normalizeLine(line, opts));
  const changes = diffArrays(leftKeys, rightKeys);

  const rows: DiffRow[] = [];
  const blocks: DiffBlock[] = [];

  let leftCursor = 0;
  let rightCursor = 0;
  let pendingLeft: string[] = [];
  let pendingRight: string[] = [];
  let pendingLeftStart = 0;
  let pendingRightStart = 0;

  const pushEqualRows = (count: number): void => {
    for (let k = 0; k < count; k++) {
      const li = leftCursor + k;
      const ri = rightCursor + k;
      const leftLine = left.lines[li];
      const rightLine = right.lines[ri];
      rows.push({
        id: `row-${rows.length}`,
        kind: 'equal',
        left: {
          lineNo: li + 1,
          text: leftLine,
          segments: wholeLineSegments(leftLine, 'equal'),
        },
        right: {
          lineNo: ri + 1,
          text: rightLine,
          segments: wholeLineSegments(rightLine, 'equal'),
        },
        blockIndex: null,
      });
    }
  };

  const flushPending = (): void => {
    if (pendingLeft.length === 0 && pendingRight.length === 0) return;
    const blockIndex = blocks.length;
    const rowStart = rows.length;
    const leftStart = pendingLeftStart;
    const rightStart = pendingRightStart;
    const ops = alignLines(pendingLeft, pendingRight, opts);

    for (const op of ops) {
      if (op.type === 'pair') {
        const l = op.leftIndex as number;
        const r = op.rightIndex as number;
        const leftLine = pendingLeft[l];
        const rightLine = pendingRight[r];
        const inline = diffInline(leftLine, rightLine, opts);
        rows.push({
          id: `row-${rows.length}`,
          kind: 'modified',
          left: { lineNo: leftStart + l + 1, text: leftLine, segments: inline.left },
          right: { lineNo: rightStart + r + 1, text: rightLine, segments: inline.right },
          blockIndex,
        });
      } else if (op.type === 'del') {
        const l = op.leftIndex as number;
        const text = pendingLeft[l];
        rows.push({
          id: `row-${rows.length}`,
          kind: 'deleted',
          left: { lineNo: leftStart + l + 1, text, segments: wholeLineSegments(text, 'delete') },
          right: null,
          blockIndex,
        });
      } else {
        const r = op.rightIndex as number;
        const text = pendingRight[r];
        rows.push({
          id: `row-${rows.length}`,
          kind: 'inserted',
          left: null,
          right: { lineNo: rightStart + r + 1, text, segments: wholeLineSegments(text, 'insert') },
          blockIndex,
        });
      }
    }

    const leftCount = pendingLeft.length;
    const rightCount = pendingRight.length;
    let kind: DiffBlockKind;
    if (leftCount > 0 && rightCount > 0) kind = 'modify';
    else if (leftCount > 0) kind = 'delete';
    else kind = 'insert';

    blocks.push({
      index: blockIndex,
      kind,
      rowStart,
      rowEnd: rows.length,
      leftStart,
      leftEnd: leftStart + leftCount,
      rightStart,
      rightEnd: rightStart + rightCount,
      leftLineStart: leftCount > 0 ? leftStart + 1 : null,
      rightLineStart: rightCount > 0 ? rightStart + 1 : null,
      leftCount,
      rightCount,
      leftPreview: makePreview(pendingLeft),
      rightPreview: makePreview(pendingRight),
    });

    pendingLeft = [];
    pendingRight = [];
  };

  for (const change of changes) {
    const count = change.count;
    if (!change.added && !change.removed) {
      flushPending();
      pushEqualRows(count);
      leftCursor += count;
      rightCursor += count;
      continue;
    }
    if (pendingLeft.length === 0 && pendingRight.length === 0) {
      pendingLeftStart = leftCursor;
      pendingRightStart = rightCursor;
    }
    if (change.removed) {
      for (let k = 0; k < count; k++) pendingLeft.push(left.lines[leftCursor + k]);
      leftCursor += count;
    }
    if (change.added) {
      for (let k = 0; k < count; k++) pendingRight.push(right.lines[rightCursor + k]);
      rightCursor += count;
    }
  }
  flushPending();

  let eofChanged = false;
  if (left.trailingNewline !== right.trailingNewline) {
    eofChanged = true;
    const eof: EofInfo = { left: left.trailingNewline, right: right.trailingNewline };
    const rowIndex = rows.length;
    const blockIndex = blocks.length;
    rows.push({
      id: `row-${rowIndex}`,
      kind: 'eof',
      left: null,
      right: null,
      blockIndex,
      eof,
    });
    blocks.push({
      index: blockIndex,
      kind: 'eof',
      rowStart: rowIndex,
      rowEnd: rowIndex + 1,
      leftStart: left.lines.length,
      leftEnd: left.lines.length,
      rightStart: right.lines.length,
      rightEnd: right.lines.length,
      leftLineStart: null,
      rightLineStart: null,
      leftCount: 0,
      rightCount: 0,
      leftPreview: eofPreview(left.trailingNewline),
      rightPreview: eofPreview(right.trailingNewline),
      eof,
    });
  }

  let added = 0;
  let removed = 0;
  let modified = 0;
  let equal = 0;
  for (const row of rows) {
    if (row.kind === 'inserted') added++;
    else if (row.kind === 'deleted') removed++;
    else if (row.kind === 'modified') modified++;
    else if (row.kind === 'equal') equal++;
  }

  const leftLines = left.lines.length;
  const rightLines = right.lines.length;
  const denominator = leftLines + rightLines;
  const similarity = denominator === 0 ? 1 : (equal * 2 + modified) / denominator;

  const stats: DiffStats = {
    blocks: blocks.length,
    added,
    removed,
    modified,
    equal,
    eofChanged,
    leftLines,
    rightLines,
    totalRows: rows.length,
    similarity,
  };

  return { rows, blocks, stats, options: opts };
}
