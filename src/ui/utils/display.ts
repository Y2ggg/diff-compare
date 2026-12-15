import type { DiffRow } from '../../shared/model';
import type { DisplayItem, GapInfo } from '../types';

/** Contiguous runs of equal rows, in row order. */
export function computeGaps(rows: DiffRow[]): GapInfo[] {
  const gaps: GapInfo[] = [];
  let i = 0;
  while (i < rows.length) {
    if (rows[i].blockIndex == null) {
      let j = i;
      while (j < rows.length && rows[j].blockIndex == null) j += 1;
      gaps.push({
        index: gaps.length,
        key: `gap-${i}-${j}`,
        start: i,
        end: j,
        count: j - i,
      });
      i = j;
    } else {
      i += 1;
    }
  }
  return gaps;
}

/**
 * Flatten rows into rendered items. When "diff only" is active, equal runs
 * become either a collapsed placeholder or their expanded rows.
 */
export function buildDisplayItems(
  rows: DiffRow[],
  diffOnly: boolean,
  expanded: ReadonlySet<string>,
): DisplayItem[] {
  if (!diffOnly) {
    return rows.map((row, rowIndex) => ({ kind: 'row', row, rowIndex }));
  }
  const items: DisplayItem[] = [];
  let gapIndex = 0;
  let i = 0;
  while (i < rows.length) {
    if (rows[i].blockIndex == null) {
      let j = i;
      while (j < rows.length && rows[j].blockIndex == null) j += 1;
      const gap: GapInfo = {
        index: gapIndex,
        key: `gap-${i}-${j}`,
        start: i,
        end: j,
        count: j - i,
      };
      gapIndex += 1;
      if (expanded.has(gap.key)) {
        for (let k = i; k < j; k += 1) items.push({ kind: 'row', row: rows[k], rowIndex: k });
      } else {
        items.push({ kind: 'gap', gap });
      }
      i = j;
    } else {
      items.push({ kind: 'row', row: rows[i], rowIndex: i });
      i += 1;
    }
  }
  return items;
}

/** Map each block index to its first rendered item position and row span. */
export function computeBlockPositions(
  displayItems: DisplayItem[],
): Map<number, { start: number; span: number }> {
  const map = new Map<number, { start: number; span: number }>();
  displayItems.forEach((item, index) => {
    if (item.kind !== 'row') return;
    const blockIndex = item.row.blockIndex;
    if (blockIndex == null) return;
    const existing = map.get(blockIndex);
    if (existing) existing.span += 1;
    else map.set(blockIndex, { start: index, span: 1 });
  });
  return map;
}
