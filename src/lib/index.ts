/**
 * DiffCompare diff engine public API.
 *
 * UI code imports everything it needs from `../lib`; no UI module should
 * re-implement diffing, merging, normalization or export logic.
 */
export { DEFAULT_DIFF_OPTIONS, resolveDiffOptions } from './options';
export { computeDiff } from './diff';
export { applyBlockCopy } from './merge';
export {
  countLines,
  normalizeEditedText,
  splitTextLines,
  serializeLines,
  normalizeLine,
  utf8ByteLength,
} from './text';
export { buildUnifiedDiff, DEFAULT_CONTEXT_LINES } from './unified';
export { buildHtmlReport } from './report';
export { tokenizeInline, diffInline } from './inline';
export type {
  CopyDirection,
  CopyResult,
  DiffBlock,
  DiffBlockKind,
  DiffCell,
  DiffOptions,
  DiffResult,
  DiffRow,
  DiffRowKind,
  DiffStats,
  EofInfo,
  HtmlReportParams,
  InlineSegment,
  ReportMeta,
  UnifiedDiffParams,
} from '../shared/model';
export type { Eol, Side } from '../shared/contracts';
