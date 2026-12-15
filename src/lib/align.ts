import type { DiffOptions } from '../shared/model';
import { normalizeLine } from './text';

/**
 * Line alignment inside a change block.
 *
 * A change block produced by the line-level diff contains `n` deleted (left)
 * lines and `m` inserted (right) lines. We pair lines that look alike so they
 * become `modified` rows with inline highlights; unpaired lines remain
 * `deleted` / `inserted` rows.
 *
 * Small and medium blocks use an exact monotonic dynamic program that maximizes
 * the sum of line similarities. Large blocks use a bounded-lookahead greedy
 * alignment so huge rewrites stay fast; see `alignGreedy`.
 */

export interface AlignmentOp {
  type: 'pair' | 'del' | 'ins';
  leftIndex?: number;
  rightIndex?: number;
}

/** Minimum line similarity required for the DP to pair two lines. */
export const PAIR_THRESHOLD = 0.4;

/** Above this many (left x right) pairs we switch from exact DP to greedy. */
const EXACT_DP_CELL_LIMIT = 40_000;
const GREEDY_WINDOW = 8;
const GREEDY_AXIS_LOOKAHEAD = 1024;
/** Hard cap on lookahead similarity evaluations so pathological blocks stay fast. */
const GREEDY_AXIS_BUDGET = 80_000;
const GREEDY_REWRITE_SAMPLE = 24;
const GREEDY_REWRITE_MIN_HIT_RATIO = 0.25;

interface LineProfile {
  norm: string;
  chars: string[];
  bigrams: Map<string, number>;
  bigramCount: number;
}

function buildProfile(raw: string, options: DiffOptions): LineProfile {
  const norm = normalizeLine(raw, options);
  const chars = Array.from(norm);
  const bigrams = new Map<string, number>();
  let bigramCount = 0;
  if (chars.length === 1) {
    bigrams.set(chars[0], 1);
    bigramCount = 1;
  } else {
    for (let i = 0; i + 1 < chars.length; i++) {
      const bg = chars[i] + chars[i + 1];
      bigrams.set(bg, (bigrams.get(bg) ?? 0) + 1);
      bigramCount++;
    }
  }
  return { norm, chars, bigrams, bigramCount };
}

function diceMaps(
  a: Map<string, number>,
  b: Map<string, number>,
  totalA: number,
  totalB: number,
): number {
  if (totalA === 0 || totalB === 0) return 0;
  const [small, large] = a.size <= b.size ? [a, b] : [b, a];
  let common = 0;
  for (const [key, count] of small) {
    const other = large.get(key);
    if (other !== undefined) common += Math.min(count, other);
  }
  return (2 * common) / (totalA + totalB);
}

function charDice(a: string[], b: string[]): number {
  if (a.length === 0 || b.length === 0) return 0;
  const counts = new Map<string, number>();
  for (const ch of a) counts.set(ch, (counts.get(ch) ?? 0) + 1);
  let common = 0;
  for (const ch of b) {
    const n = counts.get(ch);
    if (n !== undefined && n > 0) {
      common++;
      counts.set(ch, n - 1);
    }
  }
  return (2 * common) / (a.length + b.length);
}

/**
 * Similarity of two lines in [0, 1].
 *
 * Primarily the Dice coefficient over character bigrams (multiset, so repeated
 * characters matter), which behaves well for both English and Chinese lines.
 * Very short lines (<= 4 code points) fall back to unigram Dice because bigrams
 * are too brittle there (`cat` vs `cut`).
 */
function profileSimilarity(a: LineProfile, b: LineProfile): number {
  if (a.norm === b.norm) return 1;
  if (a.norm.length === 0 || b.norm.length === 0) return 0;
  const bigram = diceMaps(a.bigrams, b.bigrams, a.bigramCount, b.bigramCount);
  if (Math.max(a.chars.length, b.chars.length) <= 4) {
    return Math.max(bigram, charDice(a.chars, b.chars));
  }
  return bigram;
}

/** Pair lines positionally (used for full rewrites and leftover gaps). */
function positionalOps(n: number, m: number): AlignmentOp[] {
  const ops: AlignmentOp[] = [];
  const paired = Math.min(n, m);
  for (let k = 0; k < paired; k++) ops.push({ type: 'pair', leftIndex: k, rightIndex: k });
  for (let k = paired; k < n; k++) ops.push({ type: 'del', leftIndex: k });
  for (let k = paired; k < m; k++) ops.push({ type: 'ins', rightIndex: k });
  return ops;
}

function emitGap(l0: number, l1: number, r0: number, r1: number, ops: AlignmentOp[]): void {
  const lenL = l1 - l0;
  const lenR = r1 - r0;
  const paired = Math.min(lenL, lenR);
  for (let k = 0; k < paired; k++) {
    ops.push({ type: 'pair', leftIndex: l0 + k, rightIndex: r0 + k });
  }
  for (let k = paired; k < lenL; k++) ops.push({ type: 'del', leftIndex: l0 + k });
  for (let k = paired; k < lenR; k++) ops.push({ type: 'ins', rightIndex: r0 + k });
}

function alignExact(left: LineProfile[], right: LineProfile[]): AlignmentOp[] {
  const n = left.length;
  const m = right.length;
  const width = m + 1;
  const dp = new Float64Array((n + 1) * width);
  // 0 = delete left line, 1 = insert right line, 2 = pair.
  const choice = new Uint8Array((n + 1) * width);

  for (let i = 1; i <= n; i++) {
    const row = i * width;
    const prev = (i - 1) * width;
    for (let j = 1; j <= m; j++) {
      let best = dp[prev + j]; // delete left[i - 1]
      let ch = 0;
      const insertValue = dp[row + j - 1];
      if (insertValue > best) {
        best = insertValue;
        ch = 1;
      }
      const sim = profileSimilarity(left[i - 1], right[j - 1]);
      if (sim >= PAIR_THRESHOLD) {
        const candidate = dp[prev + j - 1] + sim;
        if (candidate >= best) {
          best = candidate;
          ch = 2;
        }
      }
      dp[row + j] = best;
      choice[row + j] = ch;
    }
  }

  const pairs: Array<[number, number]> = [];
  let i = n;
  let j = m;
  while (i > 0 && j > 0) {
    const ch = choice[i * width + j];
    if (ch === 2) {
      pairs.push([i - 1, j - 1]);
      i--;
      j--;
    } else if (ch === 1) {
      j--;
    } else {
      i--;
    }
  }
  pairs.reverse();

  const ops: AlignmentOp[] = [];
  let li = 0;
  let ri = 0;
  for (const [pi, pj] of pairs) {
    emitGap(li, pi, ri, pj, ops);
    ops.push({ type: 'pair', leftIndex: pi, rightIndex: pj });
    li = pi + 1;
    ri = pj + 1;
  }
  emitGap(li, n, ri, m, ops);
  return ops;
}

/** Sample similarity along one diagonal (right index = left index + offset). */
function diagonalHitRatio(left: LineProfile[], right: LineProfile[], offset: number): number {
  const startL = offset < 0 ? -offset : 0;
  const startR = offset > 0 ? offset : 0;
  const span = Math.min(left.length - startL, right.length - startR);
  if (span <= 0) return 0;
  const count = Math.min(GREEDY_REWRITE_SAMPLE, span);
  let hits = 0;
  for (let s = 0; s < count; s++) {
    const idx = count === 1 ? 0 : Math.floor((s * (span - 1)) / (count - 1));
    if (profileSimilarity(left[startL + idx], right[startR + idx]) >= PAIR_THRESHOLD) hits++;
  }
  return hits / count;
}

function alignGreedy(left: LineProfile[], right: LineProfile[]): AlignmentOp[] {
  const n = left.length;
  const m = right.length;

  // Detect a full rewrite cheaply: sample the main diagonal and the diagonal
  // implied by a pure leading insertion/deletion (offset n - m). When neither
  // lines up, positional pairing is both fast and visually sensible.
  const shift = m - n;
  const bestRatio = Math.max(
    diagonalHitRatio(left, right, 0),
    shift !== 0 ? diagonalHitRatio(left, right, shift) : 0,
  );
  if (bestRatio < GREEDY_REWRITE_MIN_HIT_RATIO) {
    return positionalOps(n, m);
  }

  let axisBudget = GREEDY_AXIS_BUDGET;
  const ops: AlignmentOp[] = [];
  const gapLeft: number[] = [];
  const gapRight: number[] = [];
  const flushGap = (): void => {
    if (gapLeft.length === 0 && gapRight.length === 0) return;
    const paired = Math.min(gapLeft.length, gapRight.length);
    for (let k = 0; k < paired; k++) {
      ops.push({ type: 'pair', leftIndex: gapLeft[k], rightIndex: gapRight[k] });
    }
    for (let k = paired; k < gapLeft.length; k++) ops.push({ type: 'del', leftIndex: gapLeft[k] });
    for (let k = paired; k < gapRight.length; k++) ops.push({ type: 'ins', rightIndex: gapRight[k] });
    gapLeft.length = 0;
    gapRight.length = 0;
  };

  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    if (i >= n) {
      gapRight.push(j++);
      continue;
    }
    if (j >= m) {
      gapLeft.push(i++);
      continue;
    }
    if (profileSimilarity(left[i], right[j]) >= PAIR_THRESHOLD) {
      flushGap();
      ops.push({ type: 'pair', leftIndex: i, rightIndex: j });
      i++;
      j++;
      continue;
    }

    // Bounded lookahead in both dimensions (handles local edits and shifts).
    let bestDi = -1;
    let bestDj = -1;
    let bestScore = 0;
    for (let di = 0; di <= GREEDY_WINDOW && i + di < n; di++) {
      for (let dj = 0; dj <= GREEDY_WINDOW && j + dj < m; dj++) {
        if (di === 0 && dj === 0) continue;
        if (di + dj > GREEDY_WINDOW + 2) continue;
        const sim = profileSimilarity(left[i + di], right[j + dj]);
        if (sim >= PAIR_THRESHOLD) {
          const score = sim - 0.01 * (di + dj);
          if (score > bestScore) {
            bestScore = score;
            bestDi = di;
            bestDj = dj;
          }
        }
      }
    }
    if (bestDi >= 0) {
      for (let k = 0; k < bestDi; k++) gapLeft.push(i + k);
      for (let k = 0; k < bestDj; k++) gapRight.push(j + k);
      flushGap();
      ops.push({ type: 'pair', leftIndex: i + bestDi, rightIndex: j + bestDj });
      i += bestDi + 1;
      j += bestDj + 1;
      continue;
    }

    // Longer single-axis lookahead for bigger inserted/deleted runs. The budget
    // keeps pathological "mostly rewritten" blocks from doing quadratic work.
    // Among candidates we keep the most similar line (ties -> smallest shift).
    let insK = -1;
    let insScore = 0;
    const maxIns = Math.min(GREEDY_AXIS_LOOKAHEAD, m - j - 1, axisBudget);
    for (let k = 1; k <= maxIns; k++) {
      const sim = profileSimilarity(left[i], right[j + k]);
      if (sim >= PAIR_THRESHOLD && (insK < 0 || sim > insScore)) {
        insK = k;
        insScore = sim;
      }
    }
    axisBudget -= maxIns;
    let delK = -1;
    let delScore = 0;
    const maxDel = Math.min(GREEDY_AXIS_LOOKAHEAD, n - i - 1, Math.max(0, axisBudget));
    for (let k = 1; k <= maxDel; k++) {
      const sim = profileSimilarity(left[i + k], right[j]);
      if (sim >= PAIR_THRESHOLD && (delK < 0 || sim > delScore)) {
        delK = k;
        delScore = sim;
      }
    }
    axisBudget -= maxDel;
    if (insK >= 0 || delK >= 0) {
      if (insK >= 0 && (delK < 0 || insScore >= delScore)) {
        for (let k = 0; k < insK; k++) gapRight.push(j + k);
        flushGap();
        ops.push({ type: 'pair', leftIndex: i, rightIndex: j + insK });
        i += 1;
        j += insK + 1;
      } else {
        for (let k = 0; k < delK; k++) gapLeft.push(i + k);
        flushGap();
        ops.push({ type: 'pair', leftIndex: i + delK, rightIndex: j });
        i += delK + 1;
        j += 1;
      }
      continue;
    }

    gapLeft.push(i++);
    gapRight.push(j++);
  }
  flushGap();
  return ops;
}

/**
 * Align the deleted lines (`left`) and inserted lines (`right`) of one change
 * block. The returned operations cover every index of both arrays exactly once,
 * in strictly increasing order per side.
 */
export function alignLines(left: string[], right: string[], options: DiffOptions): AlignmentOp[] {
  const n = left.length;
  const m = right.length;
  if (n === 0) return right.map((_, i) => ({ type: 'ins', rightIndex: i }));
  if (m === 0) return left.map((_, i) => ({ type: 'del', leftIndex: i }));
  if (n === 1 && m === 1) return [{ type: 'pair', leftIndex: 0, rightIndex: 0 }];

  const leftProfiles = left.map((line) => buildProfile(line, options));
  const rightProfiles = right.map((line) => buildProfile(line, options));
  if (n * m <= EXACT_DP_CELL_LIMIT) return alignExact(leftProfiles, rightProfiles);
  return alignGreedy(leftProfiles, rightProfiles);
}
