import type { Eol, Side } from '../shared/contracts';
import type { DiffBlockKind, DiffOptions, DiffRow } from '../shared/model';

export type ThemeMode = 'dark' | 'light';

/** Renderer-side document model. Text is always LF-normalized. */
export interface DocState {
  path: string | null;
  name: string;
  text: string;
  /**
   * LF-normalized content captured at the last save (or at load time for
   * files opened from disk). `null` means the document has never been saved
   * (pasted or freshly created), which counts as dirty.
   */
  savedText: string | null;
  eol: Eol;
  encoding: string;
  encodingId: string;
  bom: boolean;
  size: number;
  modifiedAt: number;
  origin: 'file' | 'paste';
}

export type DocsState = { left: DocState | null; right: DocState | null };

export interface RecentEntry {
  id: string;
  leftPath: string;
  rightPath: string;
  leftName: string;
  rightName: string;
  openedAt: number;
}

export type ToastKind = 'success' | 'error' | 'info';

export interface ToastItem {
  id: number;
  type: ToastKind;
  message: string;
  duration: number;
  leaving: boolean;
}

/** A contiguous run of equal rows. */
export interface GapInfo {
  index: number;
  key: string;
  start: number;
  end: number;
  count: number;
}

export type DisplayItem =
  | { kind: 'row'; row: DiffRow; rowIndex: number }
  | { kind: 'gap'; gap: GapInfo };

export interface ViewportMetrics {
  top: number;
  height: number;
  scrollHeight: number;
}

export type ScrollRequestInput =
  | { kind: 'top' }
  | { kind: 'block'; blockIndex: number; align: 'center' | 'nearest' }
  | { kind: 'match'; matchIndex: number }
  | { kind: 'ratio'; ratio: number };

export type ScrollRequest = ScrollRequestInput & { nonce: number };

export interface BlockAnchor {
  index: number;
  leftStart: number;
  rightStart: number;
}

export interface SelectionIntent {
  policy: 'first' | 'nearest' | 'merge';
  anchor: BlockAnchor | null;
  scroll: 'center' | 'nearest' | 'none';
}

export interface ConfirmRequest {
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel: string;
  tone: 'danger' | 'default';
  action: () => void;
}

export type ModalState =
  | { type: 'shortcuts' }
  | ({ type: 'confirm' } & ConfirmRequest)
  | null;

/** Inline editing session (replaces the old edit / paste modals). */
export interface EditingState {
  /** `edit` updates existing documents; `paste` starts a new untitled pair. */
  source: 'edit' | 'paste';
  leftDraft: string;
  rightDraft: string;
  focusSide: Side;
}

export interface ContentSnapshot {
  text: string;
  size: number;
}

/**
 * Undo/redo only tracks document content; file metadata (path, savedText,
 * encoding, EOL) always stays with the live document so saving and undoing
 * compose correctly.
 */
export interface HistorySnapshot {
  left: ContentSnapshot | null;
  right: ContentSnapshot | null;
  /** Selection before/after the content change, used to keep block choice stable. */
  activeBlock: number | null;
  anchor: BlockAnchor | null;
}

export interface HistoryState {
  past: HistorySnapshot[];
  future: HistorySnapshot[];
}

export interface BlockMeta {
  blockIndex: number;
  rowStart: number;
  rowEnd: number;
  kind: DiffBlockKind;
}

export type { DiffOptions, DiffRow };
export type { Eol, Side };
