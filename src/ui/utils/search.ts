import type { Side } from '../../shared/contracts';
import type { DiffRow } from '../../shared/model';

export interface SearchMatch {
  /** Global order index (0-based) used for navigation and highlighting. */
  index: number;
  rowIndex: number;
  side: Side;
  /** Character range inside the cell text. */
  start: number;
  end: number;
}

export const SEARCH_MATCH_LIMIT = 5000;

/**
 * Find literal occurrences inside every rendered cell, left side first, row by
 * row. Matches are computed against the full row list so collapsed equal rows
 * still participate in the result count.
 */
export function findMatches(
  rows: DiffRow[],
  query: string,
  caseSensitive: boolean,
  limit: number = SEARCH_MATCH_LIMIT,
): SearchMatch[] {
  if (!query || !rows.length) return [];
  const needle = caseSensitive ? query : query.toLowerCase();
  if (!needle) return [];
  const out: SearchMatch[] = [];
  for (let rowIndex = 0; rowIndex < rows.length && out.length < limit; rowIndex += 1) {
    const row = rows[rowIndex];
    for (const side of ['left', 'right'] as const) {
      if (out.length >= limit) break;
      const cell = side === 'left' ? row.left : row.right;
      if (!cell || !cell.text) continue;
      const haystack = caseSensitive ? cell.text : cell.text.toLowerCase();
      let from = 0;
      while (out.length < limit) {
        const at = haystack.indexOf(needle, from);
        if (at < 0) break;
        out.push({ index: out.length, rowIndex, side, start: at, end: at + needle.length });
        from = at + Math.max(1, needle.length);
      }
    }
  }
  return out;
}

export interface RowHit {
  start: number;
  end: number;
  active: boolean;
  matchIndex: number;
  side: Side;
}

export interface RowHits {
  left: RowHit[] | null;
  right: RowHit[] | null;
}

/** Group search matches into per-row, per-side ranges for rendering. */
export function buildHitMap(matches: SearchMatch[], activeMatch: number, rowCount: number): RowHits[] {
  const map: RowHits[] = Array.from({ length: rowCount }, () => ({ left: null, right: null }));
  for (const match of matches) {
    if (match.rowIndex < 0 || match.rowIndex >= rowCount) continue;
    const entry = map[match.rowIndex];
    if (!entry) continue;
    const hit: RowHit = {
      start: match.start,
      end: match.end,
      active: match.index === activeMatch,
      matchIndex: match.index,
      side: match.side,
    };
    if (match.side === 'left') {
      if (!entry.left) entry.left = [];
      entry.left.push(hit);
    } else {
      if (!entry.right) entry.right = [];
      entry.right.push(hit);
    }
  }
  return map;
}
