import { diffArrays } from 'diff';
import type { DiffOptions, UnifiedDiffParams } from '../shared/model';
import { resolveDiffOptions } from './options';
import { normalizeLine, splitTextLines } from './text';

/** Default number of unchanged context lines around each unified-diff hunk. */
export const DEFAULT_CONTEXT_LINES = 3;

const NO_NEWLINE_MARKER = '\\ No newline at end of file';

interface PatchToken {
  key: string;
  hasNewline: boolean;
}

interface PatchLine {
  text: string;
  hasNewline: boolean;
}

interface PatchOp {
  type: 'equal' | 'del' | 'ins';
  left?: PatchLine;
  right?: PatchLine;
}

function normalizeContext(context: number | undefined): number {
  if (context === undefined || context === null || !Number.isFinite(context)) {
    return DEFAULT_CONTEXT_LINES;
  }
  return Math.max(0, Math.trunc(context));
}

function sanitizeHeaderName(name: string, fallback: string): string {
  // Newlines/tabs would break patch headers (tab is the timestamp separator).
  const cleaned = (typeof name === 'string' ? name : '').replace(/[\r\n\t]+/g, ' ').trim();
  return cleaned === '' ? fallback : cleaned;
}

function formatRange(start: number, count: number): string {
  return count === 1 ? `${start}` : `${start},${count}`;
}

function buildLineTokens(
  lines: string[],
  trailingNewline: boolean,
  options: DiffOptions,
): PatchToken[] {
  return lines.map((line, index) => ({
    key: normalizeLine(line, options),
    hasNewline: !(index === lines.length - 1 && !trailingNewline),
  }));
}

/**
 * Build the flat patch op list. Each line token carries a trailing-newline flag
 * so a missing final newline is treated as a real change (`-line` + `+line` +
 * `\ No newline at end of file`), exactly like GNU diff.
 */
function buildOps(leftText: string, rightText: string, options: DiffOptions): PatchOp[] {
  const left = splitTextLines(leftText);
  const right = splitTextLines(rightText);
  const leftTokens = buildLineTokens(left.lines, left.trailingNewline, options);
  const rightTokens = buildLineTokens(right.lines, right.trailingNewline, options);

  const changes = diffArrays<PatchToken>(leftTokens, rightTokens, {
    comparator: (a, b) => a.key === b.key && a.hasNewline === b.hasNewline,
  });

  const ops: PatchOp[] = [];
  let li = 0;
  let ri = 0;
  for (const change of changes) {
    const count = change.count;
    if (!change.added && !change.removed) {
      for (let k = 0; k < count; k++) {
        ops.push({
          type: 'equal',
          left: { text: left.lines[li + k], hasNewline: leftTokens[li + k].hasNewline },
          right: { text: right.lines[ri + k], hasNewline: rightTokens[ri + k].hasNewline },
        });
      }
      li += count;
      ri += count;
      continue;
    }
    if (change.removed) {
      for (let k = 0; k < count; k++) {
        ops.push({
          type: 'del',
          left: { text: left.lines[li + k], hasNewline: leftTokens[li + k].hasNewline },
        });
      }
      li += count;
    }
    if (change.added) {
      for (let k = 0; k < count; k++) {
        ops.push({
          type: 'ins',
          right: { text: right.lines[ri + k], hasNewline: rightTokens[ri + k].hasNewline },
        });
      }
      ri += count;
    }
  }
  return ops;
}

/**
 * Build a standard unified diff between two LF-normalized texts.
 *
 * - `--- leftName` / `+++ rightName` headers.
 * - `@@ -oldStart,oldCount +newStart,newCount @@` hunks (count omitted when 1,
 *   GNU diff / git style), `context` unchanged lines around each hunk
 *   (default 3, hunks merge when separated by <= `2 * context` unchanged lines).
 * - `\ No newline at end of file` markers whenever a displayed line lacks its
 *   trailing newline (including context lines).
 * - Ignore options are honoured: lines equal under the options are context and
 *   a trailing-newline-only change still produces a hunk.
 * - Returns `''` when there is nothing to report.
 */
export function buildUnifiedDiff(params: UnifiedDiffParams): string {
  const leftName = sanitizeHeaderName(params.leftName, 'left');
  const rightName = sanitizeHeaderName(params.rightName, 'right');
  const options = resolveDiffOptions(params.options);
  const context = normalizeContext(params.context);
  const ops = buildOps(params.leftText ?? '', params.rightText ?? '', options);

  const changeIndices: number[] = [];
  for (let i = 0; i < ops.length; i++) {
    if (ops[i].type !== 'equal') changeIndices.push(i);
  }
  if (changeIndices.length === 0) return '';

  // Group changes into hunks: equal gaps of <= 2 * context lines are merged.
  const groups: Array<[number, number]> = [];
  let groupStart = changeIndices[0];
  let groupEnd = changeIndices[0];
  for (let idx = 1; idx < changeIndices.length; idx++) {
    const current = changeIndices[idx];
    const equalGap = current - groupEnd - 1;
    if (equalGap <= 2 * context) {
      groupEnd = current;
    } else {
      groups.push([groupStart, groupEnd]);
      groupStart = current;
      groupEnd = current;
    }
  }
  groups.push([groupStart, groupEnd]);

  // Prefix counts let us compute old/new line numbers for every hunk.
  const leftPrefix = new Array<number>(ops.length + 1).fill(0);
  const rightPrefix = new Array<number>(ops.length + 1).fill(0);
  for (let i = 0; i < ops.length; i++) {
    leftPrefix[i + 1] = leftPrefix[i] + (ops[i].left ? 1 : 0);
    rightPrefix[i + 1] = rightPrefix[i] + (ops[i].right ? 1 : 0);
  }

  const out: string[] = [`--- ${leftName}`, `+++ ${rightName}`];

  for (const [firstChange, lastChange] of groups) {
    const from = Math.max(0, firstChange - context);
    const to = Math.min(ops.length, lastChange + context + 1);
    const oldCount = leftPrefix[to] - leftPrefix[from];
    const newCount = rightPrefix[to] - rightPrefix[from];
    const oldStart = oldCount === 0 ? leftPrefix[from] : leftPrefix[from] + 1;
    const newStart = newCount === 0 ? rightPrefix[from] : rightPrefix[from] + 1;
    out.push(`@@ -${formatRange(oldStart, oldCount)} +${formatRange(newStart, newCount)} @@`);

    for (let i = from; i < to; i++) {
      const op = ops[i];
      if (op.type === 'equal') {
        const line = op.left as PatchLine;
        out.push(` ${line.text}`);
        if (!line.hasNewline) out.push(NO_NEWLINE_MARKER);
      } else if (op.type === 'del') {
        const line = op.left as PatchLine;
        out.push(`-${line.text}`);
        if (!line.hasNewline) out.push(NO_NEWLINE_MARKER);
      } else {
        const line = op.right as PatchLine;
        out.push(`+${line.text}`);
        if (!line.hasNewline) out.push(NO_NEWLINE_MARKER);
      }
    }
  }

  return `${out.join('\n')}\n`;
}
