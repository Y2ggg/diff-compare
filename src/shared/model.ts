/**
 * Diff engine data model shared by the diff engine and the UI.
 */

import type { DiffOptions } from './contracts';

export type { DiffOptions };

export interface InlineSegment {
  /** `equal` on both sides, `delete` on the left, `insert` on the right. */
  type: 'equal' | 'delete' | 'insert';
  text: string;
}

export interface DiffCell {
  /** 1-based line number in the source document. */
  lineNo: number;
  /** Raw line text without the line ending. */
  text: string;
  /**
   * Highlight segments. `segments.map(s => s.text).join('') === text` always
   * holds, so the UI can safely layer search highlights on top.
   */
  segments: InlineSegment[];
}

export type DiffRowKind = 'equal' | 'modified' | 'deleted' | 'inserted' | 'eof';

export interface EofInfo {
  /** Whether the left document ends with a newline. */
  left: boolean;
  /** Whether the right document ends with a newline. */
  right: boolean;
}

export interface DiffRow {
  /** Stable unique id within one DiffResult, e.g. "row-12". */
  id: string;
  kind: DiffRowKind;
  /** Present unless the row is a right-only insertion or an EOF marker. */
  left: DiffCell | null;
  /** Present unless the row is a left-only deletion or an EOF marker. */
  right: DiffCell | null;
  /** Index into DiffResult.blocks, or null for equal rows. */
  blockIndex: number | null;
  /** Only present for `kind === 'eof'`. */
  eof?: EofInfo;
}

export type DiffBlockKind = 'modify' | 'delete' | 'insert' | 'eof';

export interface DiffBlock {
  /** Zero-based index inside DiffResult.blocks. */
  index: number;
  kind: DiffBlockKind;
  /** Inclusive start row index into DiffResult.rows. */
  rowStart: number;
  /** Exclusive end row index into DiffResult.rows. */
  rowEnd: number;
  /** Zero-based [start, end) line ranges in the left document. */
  leftStart: number;
  leftEnd: number;
  /** Zero-based [start, end) line ranges in the right document. */
  rightStart: number;
  rightEnd: number;
  /** 1-based first line number for display, or null when the side has no line. */
  leftLineStart: number | null;
  rightLineStart: number | null;
  /** Number of content lines contributed by each side (EOF marker counts 0). */
  leftCount: number;
  rightCount: number;
  /** Short human-readable previews for the difference navigator. */
  leftPreview: string;
  rightPreview: string;
  /** Only present for `kind === 'eof'`. */
  eof?: EofInfo;
}

export interface DiffStats {
  /** Number of change blocks; includes a trailing-newline-only block. */
  blocks: number;
  /** Right-only content lines (insertions). */
  added: number;
  /** Left-only content lines (deletions). */
  removed: number;
  /** Paired changed lines. */
  modified: number;
  /** Unchanged rows. */
  equal: number;
  /** True when the files differ only (or also) in trailing newline. */
  eofChanged: boolean;
  leftLines: number;
  rightLines: number;
  totalRows: number;
  /** 0..1 similarity score: (equal * 2 + modified) / (leftLines + rightLines). */
  similarity: number;
}

export interface DiffResult {
  rows: DiffRow[];
  blocks: DiffBlock[];
  stats: DiffStats;
  options: DiffOptions;
}

export type CopyDirection = 'left-to-right' | 'right-to-left';

export interface CopyResult {
  leftText: string;
  rightText: string;
}

export interface UnifiedDiffParams {
  leftName: string;
  rightName: string;
  leftText: string;
  rightText: string;
  options: DiffOptions;
  /** Number of unchanged context lines around each hunk. Default 3. */
  context?: number;
}

export interface ReportMeta {
  path?: string | null;
  encoding?: string;
  eol?: string;
}

export interface HtmlReportParams {
  leftName: string;
  rightName: string;
  leftText: string;
  rightText: string;
  result: DiffResult;
  options: DiffOptions;
  generatedAt?: Date;
  leftMeta?: ReportMeta;
  rightMeta?: ReportMeta;
}
