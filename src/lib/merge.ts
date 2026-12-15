import type { CopyDirection, CopyResult, DiffBlock } from '../shared/model';
import { serializeLines, splitTextLines, type ParsedText } from './text';

function clampIndex(value: number, length: number): number {
  if (!Number.isFinite(value)) return 0;
  const n = Math.trunc(value);
  if (n < 0) return 0;
  if (n > length) return length;
  return n;
}

function clampRange(start: number, end: number, length: number): [number, number] {
  const s = clampIndex(start, length);
  const e = clampIndex(end, length);
  return e < s ? [s, s] : [s, e];
}

/**
 * Fix the target's trailing newline to match the source (EOF block copy).
 * When the source has no trailing newline, trailing empty target lines are
 * dropped because a text cannot end with an empty line without a newline.
 */
function applyEofCopy(target: ParsedText, sourceTrailing: boolean): string {
  if (sourceTrailing) {
    return serializeLines(target.lines, true);
  }
  let end = target.lines.length;
  while (end > 0 && target.lines[end - 1] === '') end--;
  return serializeLines(target.lines.slice(0, end), false);
}

/**
 * Copy the content of `block` from the source side to the target side.
 *
 * - `left-to-right`: source = left, target = right.
 * - `right-to-left`: source = right, target = left.
 *
 * For content blocks the target line range `[targetStart, targetEnd)` is
 * replaced by the source line range `[sourceStart, sourceEnd)`; inserting into
 * an empty range = insert, replacing with an empty range = delete, replacing
 * both = modify. The target's trailing newline is preserved unless the target
 * ends up with no lines at all. EOF blocks only adjust the target's trailing
 * newline to match the source's.
 *
 * Passing the block returned by the latest `computeDiff(leftText, rightText)`
 * guarantees the 0-based line ranges match the texts; out-of-range indices are
 * clamped defensively.
 */
export function applyBlockCopy(
  leftText: string,
  rightText: string,
  block: DiffBlock,
  direction: CopyDirection,
): CopyResult {
  if (direction !== 'left-to-right' && direction !== 'right-to-left') {
    throw new Error(`applyBlockCopy: unsupported direction "${String(direction)}"`);
  }
  const safeLeftText = typeof leftText === 'string' ? leftText : '';
  const safeRightText = typeof rightText === 'string' ? rightText : '';
  if (!block || typeof block !== 'object') {
    return { leftText: safeLeftText, rightText: safeRightText };
  }

  const left = splitTextLines(safeLeftText);
  const right = splitTextLines(safeRightText);

  if (block.kind === 'eof') {
    if (direction === 'left-to-right') {
      return { leftText: safeLeftText, rightText: applyEofCopy(right, left.trailingNewline) };
    }
    return { leftText: applyEofCopy(left, right.trailingNewline), rightText: safeRightText };
  }

  if (direction === 'left-to-right') {
    const [srcStart, srcEnd] = clampRange(block.leftStart, block.leftEnd, left.lines.length);
    const [tgtStart, tgtEnd] = clampRange(block.rightStart, block.rightEnd, right.lines.length);
    const inserted = left.lines.slice(srcStart, srcEnd);
    const nextLines = right.lines.slice(0, tgtStart).concat(inserted, right.lines.slice(tgtEnd));
    const nextText = serializeLines(
      nextLines,
      nextLines.length === 0 ? false : right.trailingNewline,
    );
    return { leftText: safeLeftText, rightText: nextText };
  }

  const [srcStart, srcEnd] = clampRange(block.rightStart, block.rightEnd, right.lines.length);
  const [tgtStart, tgtEnd] = clampRange(block.leftStart, block.leftEnd, left.lines.length);
  const inserted = right.lines.slice(srcStart, srcEnd);
  const nextLines = left.lines.slice(0, tgtStart).concat(inserted, left.lines.slice(tgtEnd));
  const nextText = serializeLines(
    nextLines,
    nextLines.length === 0 ? false : left.trailingNewline,
  );
  return { leftText: nextText, rightText: safeRightText };
}
