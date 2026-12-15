import type { InlineSegment } from '../../shared/model';
import type { RowHit } from './search';

export type PieceTone = 'equal' | 'delete' | 'insert';
export type PieceHit = 'none' | 'hit' | 'active';

export interface RenderPiece {
  text: string;
  tone: PieceTone;
  hit: PieceHit;
  matchIndex: number | null;
}

/**
 * Split a cell's text into renderable spans, taking both the engine's inline
 * segments and the active search hit ranges into account. Segments and hits
 * are merged at their shared boundary points so highlights can stack cleanly.
 */
export function buildPieces(
  text: string,
  segments: InlineSegment[] | undefined,
  hits: RowHit[] | null | undefined,
  inline: boolean,
): RenderPiece[] {
  if (!text) return [];

  const baseSegments: InlineSegment[] =
    inline && segments && segments.length > 0 ? segments : [{ type: 'equal', text }];

  const cuts = new Set<number>([0, text.length]);
  const segSpans: Array<{ start: number; end: number; tone: PieceTone }> = [];
  let pos = 0;
  for (const segment of baseSegments) {
    const len = segment.text.length;
    if (len === 0) continue;
    const start = pos;
    const end = pos + len;
    const tone: PieceTone =
      segment.type === 'delete' ? 'delete' : segment.type === 'insert' ? 'insert' : 'equal';
    segSpans.push({ start, end, tone });
    cuts.add(start);
    cuts.add(end);
    pos = end;
  }
  if (pos < text.length) {
    segSpans.push({ start: pos, end: text.length, tone: 'equal' });
    cuts.add(pos);
    cuts.add(text.length);
  }

  const sortedHits = hits ? [...hits].sort((a, b) => a.start - b.start) : [];
  for (const hit of sortedHits) {
    cuts.add(Math.max(0, Math.min(text.length, hit.start)));
    cuts.add(Math.max(0, Math.min(text.length, hit.end)));
  }

  const points = Array.from(cuts)
    .filter((n) => n >= 0 && n <= text.length)
    .sort((a, b) => a - b);

  const pieces: RenderPiece[] = [];
  let segIdx = 0;
  let hitIdx = 0;
  for (let i = 0; i < points.length - 1; i += 1) {
    const a = points[i];
    const b = points[i + 1];
    if (b <= a) continue;

    while (segIdx < segSpans.length - 1 && a >= segSpans[segIdx].end) segIdx += 1;
    const seg = segSpans[segIdx];
    const tone: PieceTone = seg && a >= seg.start && a < seg.end ? seg.tone : 'equal';

    while (hitIdx < sortedHits.length - 1 && a >= sortedHits[hitIdx].end) hitIdx += 1;
    const h = sortedHits[hitIdx];
    let hit: PieceHit = 'none';
    let matchIndex: number | null = null;
    if (h && a >= h.start && a < h.end) {
      hit = h.active ? 'active' : 'hit';
      matchIndex = h.matchIndex;
    }

    const part = text.slice(a, b);
    const last = pieces[pieces.length - 1];
    if (last && last.tone === tone && last.hit === hit && last.matchIndex === matchIndex) {
      last.text += part;
    } else {
      pieces.push({ text: part, tone, hit, matchIndex });
    }
  }
  return pieces;
}
