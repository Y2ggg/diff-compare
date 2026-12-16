import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  CircleSlash2,
  CornerDownRight,
} from 'lucide-react';
import { altKeyLabel, modKeyLabel } from '../../platform';
import type {
  CopyDirection,
  DiffCell,
  DiffRow,
  DiffRowKind,
  DiffStats,
  EofInfo,
} from '../../shared/model';
import type {
  DisplayItem,
  GapInfo,
  ScrollRequest,
  Side,
  ViewportMetrics,
} from '../types';
import { buildPieces } from '../utils/highlight';
import {
  applyLineInput,
  ghostInfo,
  mergeLineBackward,
  mergeLineForward,
  type Caret,
  type GhostInfo,
} from '../utils/liveEdit';
import type { RowHit, RowHits } from '../utils/search';
import { cx } from '../utils/format';

export interface EditFocusRequest {
  side: Side;
  lineNo: number;
  nonce: number;
}

interface DiffTableProps {
  rows: DiffRow[];
  displayItems: DisplayItem[];
  stats: DiffStats | null;
  activeBlock: number | null;
  activeBlockFirstRow: number;
  wrap: boolean;
  zoom: number;
  hits: RowHits[];
  searchActive: boolean;
  scrollRequest: ScrollRequest | null;
  leftText: string;
  rightText: string;
  diffOnly: boolean;
  focusRequest: EditFocusRequest | null;
  onEditText: (side: Side, nextText: string) => void;
  onEditFocus: () => void;
  onSelectBlock: (index: number) => void;
  onCopy: (direction: CopyDirection) => void;
  onExpandGap: (key: string) => void;
  onViewportChange: (metrics: ViewportMetrics) => void;
}

interface PendingCaret {
  side: Side;
  lineNo: number;
  start: number;
  end: number;
  scroll: boolean;
}

function CellContent({
  cell,
  kind,
  hits,
}: {
  cell: DiffCell;
  kind: DiffRowKind | 'ghost';
  hits: RowHit[] | null;
}): React.ReactElement {
  const pieces = buildPieces(cell.text, cell.segments, hits, kind === 'modified');
  if (pieces.length === 0) return <></>;
  return (
    <>
      {pieces.map((piece, index) => {
        const className = cx(
          piece.tone !== 'equal' && `seg seg--${piece.tone}`,
          piece.hit === 'hit' && 'search-hit',
          piece.hit === 'active' && 'search-hit search-hit--active',
        );
        return (
          <span
            key={`${index}-${piece.matchIndex ?? 'x'}`}
            className={className || undefined}
            data-diff-inline={piece.tone !== 'equal' ? piece.tone : undefined}
            data-search-hit={piece.hit !== 'none' ? 'true' : undefined}
            data-match-index={piece.matchIndex ?? undefined}
            data-match-active={piece.hit === 'active' ? 'true' : undefined}
          >
            {piece.text}
          </span>
        );
      })}
    </>
  );
}

function EofLine({ hasNewline }: { hasNewline: boolean }) {
  return (
    <div className="diff-line-text eof-line">
      <span className="eof-icon" aria-hidden="true">
        {hasNewline ? (
          <CornerDownRight size={13} strokeWidth={2} />
        ) : (
          <CircleSlash2 size={13} strokeWidth={2} />
        )}
      </span>
      <span>{hasNewline ? '文件末尾有换行' : '文件末尾无换行'}</span>
    </div>
  );
}

/**
 * A single always-editable line.
 *
 * The visible, syntax-highlighted text is a pointer-transparent layer; a
 * transparent-text textarea sits exactly on top so clicks, selection, IME and
 * native editing work normally. The textarea is uncontrolled to keep caret and
 * IME stable while diff rows re-align around it; the parent restores focus and
 * selection after each edit.
 */
function DiffLineEditor({
  side,
  lineNo,
  cell,
  kind,
  hits,
  wrap,
  placeholder,
  onLineInput,
  onMergeBackward,
  onMergeForward,
  onFocusLine,
}: {
  side: Side;
  lineNo: number;
  cell: DiffCell | null;
  kind: DiffRowKind | 'ghost';
  hits: RowHit[] | null;
  wrap: boolean;
  placeholder?: string;
  onLineInput: (side: Side, lineNo: number, value: string, selectionStart: number) => void;
  onMergeBackward: (side: Side, lineNo: number) => void;
  onMergeForward: (side: Side, lineNo: number) => void;
  onFocusLine: (side: Side, lineNo: number, start: number, end: number) => void;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const composingRef = useRef(false);
  const [composing, setComposing] = useState(false);
  const text = cell?.text ?? '';
  const overlayCell: DiffCell = cell ?? { lineNo, text: '', segments: [] };

  // Keep the DOM value in sync with the current line text. This runs on every
  // render (not only when `text` changes): pressing Enter leaves the old line's
  // prop unchanged while the DOM textarea briefly holds the newline, and a
  // stale DOM value would otherwise leak into later edits.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || composingRef.current) return;
    if (el.value !== text) {
      const focused = document.activeElement === el;
      const start = el.selectionStart ?? el.value.length;
      const end = el.selectionEnd ?? start;
      el.value = text;
      if (focused) {
        const max = text.length;
        el.setSelectionRange(Math.min(start, max), Math.min(end, max));
      }
    }
  });

  const commitValue = (el: HTMLTextAreaElement) => {
    const raw = el.value;
    const normalized = raw.replace(/\r\n?/g, '\n');
    const selectionStart = el.selectionStart ?? raw.length;
    // If this input inserted newlines (Enter / multiline paste), React renders
    // the trailing content as separate lines. Strip them from this textarea
    // immediately so its DOM value matches the line it represents.
    const firstBreak = normalized.indexOf('\n');
    if (firstBreak >= 0) {
      el.value = normalized.slice(0, firstBreak);
    }
    onLineInput(side, lineNo, raw, selectionStart);
  };

  return (
    <div className={cx('diff-line-editor', composing && 'is-composing')}>
      <div className="diff-line-highlight" aria-hidden="true">
        <div className="diff-line-text">
          <CellContent cell={overlayCell} kind={kind} hits={hits} />
        </div>
      </div>
      <textarea
        ref={ref}
        className="diff-line-input"
        data-diff-input="true"
        data-side={side}
        data-line-no={lineNo}
        data-testid={`diff-input-${side}-${lineNo}`}
        aria-label={`编辑${side === 'left' ? '左侧' : '右侧'}第 ${lineNo} 行`}
        defaultValue={text}
        wrap={wrap ? 'soft' : 'off'}
        rows={1}
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        autoComplete="off"
        placeholder={placeholder}
        onFocus={(event) => {
          const el = event.currentTarget;
          onFocusLine(side, lineNo, el.selectionStart ?? 0, el.selectionEnd ?? 0);
        }}
        onInput={(event) => {
          if (composingRef.current) return;
          commitValue(event.currentTarget);
        }}
        onCompositionStart={() => {
          composingRef.current = true;
          setComposing(true);
        }}
        onCompositionEnd={(event) => {
          composingRef.current = false;
          setComposing(false);
          commitValue(event.currentTarget);
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing || event.keyCode === 229) return;
          if (event.metaKey || event.ctrlKey || event.altKey) return;
          const el = event.currentTarget;
          if (
            event.key === 'Backspace' &&
            el.selectionStart === 0 &&
            el.selectionEnd === 0 &&
            lineNo > 1
          ) {
            event.preventDefault();
            onMergeBackward(side, lineNo);
            return;
          }
          if (
            event.key === 'Delete' &&
            el.selectionStart === el.value.length &&
            el.selectionEnd === el.value.length
          ) {
            // The parent ignores this when there is no next line; preventing the
            // default keeps the caret at the join point for forward merges.
            event.preventDefault();
            onMergeForward(side, lineNo);
          }
        }}
      />
    </div>
  );
}

interface RowShellProps {
  side: Side;
  kind: DiffRowKind | 'ghost';
  lineNo: number | null;
  rowIndex: number | null;
  blockIndex: number | null;
  alignKey: string;
  active: boolean;
  eof: EofInfo | null;
  ghostRole?: 'editable' | 'filler' | null;
  testId?: string;
  onClick?: () => void;
  children: ReactNode;
}

function RowShell({
  side,
  kind,
  lineNo,
  rowIndex,
  blockIndex,
  alignKey,
  active,
  eof,
  ghostRole,
  testId,
  onClick,
  children,
}: RowShellProps) {
  return (
    <div
      className={cx(
        'diff-row',
        kind === 'ghost' ? 'diff-row--ghost' : `diff-row--${kind}`,
        active && 'is-active',
        ghostRole === 'filler' && 'diff-row--ghost-filler',
        ghostRole === 'editable' && 'diff-row--ghost-editable',
      )}
      data-testid={testId}
      data-row-kind={kind}
      data-block-index={blockIndex == null ? '' : String(blockIndex)}
      data-row-index={rowIndex == null ? undefined : rowIndex}
      data-align-key={alignKey}
      data-active={active ? 'true' : undefined}
      data-eof-left={eof ? String(eof.left) : undefined}
      data-eof-right={eof ? String(eof.right) : undefined}
      data-ghost={ghostRole ?? undefined}
      onClick={onClick}
    >
      <div
        className={cx('diff-gutter', `diff-gutter--${side}`, lineNo == null && 'is-empty')}
        aria-hidden="true"
      >
        {lineNo ?? ''}
      </div>
      <div className={cx('diff-cell', `diff-cell--${side}`)}>{children}</div>
    </div>
  );
}

function GapRow({
  gap,
  side,
  onExpand,
}: {
  gap: GapInfo;
  side: Side;
  onExpand: (key: string) => void;
}) {
  return (
    <button
      type="button"
      className={cx('collapsed-gap', `collapsed-gap--${side}`)}
      data-testid="collapsed-gap"
      data-gap-index={gap.index}
      data-gap-start={gap.start}
      data-align-key={gap.key}
      aria-label={`展开折叠的 ${gap.count} 行相同内容`}
      title="展开这段相同内容"
      onClick={() => onExpand(gap.key)}
    >
      <span className="collapsed-gap-rule" aria-hidden="true" />
      <span className="collapsed-gap-label">
        <span className="collapsed-gap-dots" aria-hidden="true">
          ⋯
        </span>
        已折叠 <b>{gap.count}</b> 行相同内容 · 展开
      </span>
      <span className="collapsed-gap-rule" aria-hidden="true" />
    </button>
  );
}

type RenderItem =
  | { kind: 'display'; item: DisplayItem }
  | { kind: 'ghost'; position: 'leading' | 'trailing' };

export function DiffTable({
  rows,
  displayItems,
  stats,
  activeBlock,
  activeBlockFirstRow,
  wrap,
  zoom,
  hits,
  searchActive,
  scrollRequest,
  leftText,
  rightText,
  diffOnly,
  focusRequest,
  onEditText,
  onEditFocus,
  onSelectBlock,
  onCopy,
  onExpandGap,
  onViewportChange,
}: DiffTableProps) {
  const leftPaneRef = useRef<HTMLDivElement>(null);
  const rightPaneRef = useRef<HTMLDivElement>(null);
  const leftInnerRef = useRef<HTMLDivElement>(null);
  const rightInnerRef = useRef<HTMLDivElement>(null);
  const pillRef = useRef<HTMLDivElement>(null);
  const measureRafRef = useRef(0);
  const pendingCaretRef = useRef<PendingCaret | null>(null);
  const lastFocusNonceRef = useRef(0);
  const textRef = useRef({ left: leftText, right: rightText });
  textRef.current.left = leftText;
  textRef.current.right = rightText;

  const mod = modKeyLabel();
  const alt = altKeyLabel();
  const blocksCount = stats?.blocks ?? 0;
  const identical = blocksCount === 0 && rows.length > 0;

  const activeBlockRef = useRef(activeBlock);
  activeBlockRef.current = activeBlock;
  const activeFirstRowRef = useRef(activeBlockFirstRow);
  activeFirstRowRef.current = activeBlockFirstRow;
  const wrapRef = useRef(wrap);
  wrapRef.current = wrap;

  const updatePill = useCallback(() => {
    const pill = pillRef.current;
    const pane = leftPaneRef.current;
    const inner = leftInnerRef.current;
    if (!pill) return;
    if (!pane || !inner || activeBlockRef.current == null || activeFirstRowRef.current < 0) {
      pill.style.visibility = 'hidden';
      return;
    }
    const row = inner.querySelector<HTMLElement>(`[data-row-index="${activeFirstRowRef.current}"]`);
    if (!row) {
      pill.style.visibility = 'hidden';
      return;
    }
    const rowTop = row.offsetTop;
    const rowHeight = row.offsetHeight;
    const viewTop = pane.scrollTop;
    const viewBottom = viewTop + pane.clientHeight;
    const visible = rowTop + rowHeight > viewTop + 2 && rowTop < viewBottom - 2;
    if (!visible) {
      pill.style.visibility = 'hidden';
      return;
    }
    const centerOffset = Math.min(rowHeight / 2, 16);
    const rawTop = rowTop - viewTop + centerOffset;
    const top = Math.max(16, Math.min(pane.clientHeight - 16, rawTop));
    pill.style.top = `${Math.round(top)}px`;
    pill.style.visibility = 'visible';
  }, []);

  const reportViewport = useCallback(() => {
    const el = leftPaneRef.current;
    if (!el) return;
    onViewportChange({
      top: el.scrollTop,
      height: el.clientHeight,
      scrollHeight: el.scrollHeight,
    });
    updatePill();
  }, [onViewportChange, updatePill]);

  /**
   * In wrap mode the two panes are independent scrollers, so a wrapped row on
   * one side can be taller than its counterpart. Measure both sides and give
   * the pair the same min-height, keeping rows aligned while each pane scrolls
   * horizontally on its own.
   */
  const measureRows = useCallback(() => {
    const leftInner = leftInnerRef.current;
    const rightInner = rightInnerRef.current;
    if (!leftInner || !rightInner) return;
    const leftRows = Array.from(leftInner.querySelectorAll<HTMLElement>('[data-align-key]'));
    const rightRows = Array.from(rightInner.querySelectorAll<HTMLElement>('[data-align-key]'));
    if (leftRows.length === 0 || leftRows.length !== rightRows.length) {
      reportViewport();
      return;
    }
    for (const row of leftRows) row.style.minHeight = '';
    for (const row of rightRows) row.style.minHeight = '';
    if (!wrapRef.current) {
      reportViewport();
      return;
    }
    const leftHeights = leftRows.map((row) => row.offsetHeight);
    const rightHeights = rightRows.map((row) => row.offsetHeight);
    for (let i = 0; i < leftRows.length; i += 1) {
      const target = Math.max(leftHeights[i], rightHeights[i]);
      if (target > 0) {
        const value = `${target}px`;
        if (leftRows[i].style.minHeight !== value) leftRows[i].style.minHeight = value;
        if (rightRows[i].style.minHeight !== value) rightRows[i].style.minHeight = value;
      }
    }
    reportViewport();
  }, [reportViewport]);

  const scheduleMeasure = useCallback(() => {
    if (measureRafRef.current) return;
    measureRafRef.current = requestAnimationFrame(() => {
      measureRafRef.current = 0;
      measureRows();
    });
  }, [measureRows]);

  useLayoutEffect(() => {
    measureRows();
    return () => {
      if (measureRafRef.current) {
        cancelAnimationFrame(measureRafRef.current);
        measureRafRef.current = 0;
      }
    };
  }, [displayItems, rows, wrap, zoom, leftText, rightText, measureRows]);

  useEffect(() => {
    let cancelled = false;
    if (document.fonts?.ready) {
      void document.fonts.ready.then(() => {
        if (!cancelled) scheduleMeasure();
      });
    }
    const panes = [leftPaneRef.current, rightPaneRef.current].filter(Boolean) as HTMLDivElement[];
    const observer = new ResizeObserver(() => scheduleMeasure());
    for (const pane of panes) observer.observe(pane);
    return () => {
      cancelled = true;
      observer.disconnect();
    };
  }, [scheduleMeasure]);

  useLayoutEffect(() => {
    updatePill();
  }, [activeBlock, activeBlockFirstRow, displayItems, wrap, zoom, updatePill]);

  /**
   * Keep the caret inside the visible part of its pane (and clear of the seam
   * pill). The highlight overlay mirrors the textarea's exact layout, so a
   * DOM range on the overlay gives the caret's viewport position without
   * mutating the editable text.
   */
  const ensureCaretVisible = useCallback(
    (side: Side, lineNo: number, offset: number) => {
      const pane = side === 'left' ? leftPaneRef.current : rightPaneRef.current;
      const other = side === 'left' ? rightPaneRef.current : leftPaneRef.current;
      if (!pane) return;
      const el = pane.querySelector<HTMLTextAreaElement>(
        `textarea[data-diff-input][data-line-no="${lineNo}"]`,
      );
      if (!el) return;
      const editor = el.closest('.diff-line-editor') as HTMLElement | null;
      const layer = editor?.querySelector('.diff-line-highlight') as HTMLElement | null;
      let caret: { left: number; right: number; top: number; bottom: number } | null = null;
      if (layer) {
        const nodes: Text[] = [];
        const walker = document.createTreeWalker(layer, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          nodes.push(node as Text);
        }
        const total = nodes.reduce((sum, node) => sum + (node.textContent?.length ?? 0), 0);
        const at = Math.max(0, Math.min(total, offset));
        if (nodes.length > 0) {
          // Prefer the glyph just before the caret: its right edge is the
          // caret's x position even at the end of a wrapped line.
          let remaining = at;
          for (const node of nodes) {
            const len = node.textContent?.length ?? 0;
            if (remaining <= len && (remaining > 0 || node === nodes[0])) {
              const span = document.createRange();
              if (at <= 0) {
                span.setStart(node, 0);
                span.setEnd(node, Math.min(1, len));
              } else {
                const from = Math.max(0, remaining - 1);
                span.setStart(node, from);
                span.setEnd(node, Math.min(len, remaining));
              }
              const rect = span.getBoundingClientRect();
              if (rect.height > 0) {
                caret = {
                  left: at <= 0 ? rect.left : rect.right,
                  right: at <= 0 ? rect.left : rect.right,
                  top: rect.top,
                  bottom: rect.bottom,
                };
              }
              break;
            }
            remaining -= len;
          }
        }
      }
      if (!caret && editor) {
        const rect = editor.getBoundingClientRect();
        caret = {
          left: rect.left + 1,
          right: rect.left + 1,
          top: rect.top + 2,
          bottom: rect.top + Math.min(rect.height, 20),
        };
      }
      if (!caret) return;
      const pr = pane.getBoundingClientRect();
      let dx = 0;
      let dy = 0;
      if (!wrapRef.current) {
        const leftEdge = pr.left + 14;
        const rightEdge = pr.right - 40; // keep clear of the seam pill
        if (caret.left < leftEdge) dx = caret.left - leftEdge;
        else if (caret.right > rightEdge) dx = caret.right - rightEdge;
      }
      const topEdge = pr.top + 10;
      const bottomEdge = pr.bottom - 10;
      if (caret.top < topEdge) dy = caret.top - topEdge;
      else if (caret.bottom > bottomEdge) dy = caret.bottom - bottomEdge;
      if (dx) pane.scrollLeft += dx;
      if (dy) {
        pane.scrollTop += dy;
        if (other) other.scrollTop = pane.scrollTop;
        reportViewport();
      }
    },
    [reportViewport],
  );

  /**
   * Restore focus/selection after React re-renders rows (alignment changes,
   * line splits/merges, ghost-line transitions, or leaving diff-only mode).
   * The textareas are uncontrolled, so only focus and selection need repair.
   */
  useLayoutEffect(() => {
    const pending = pendingCaretRef.current;
    if (pending) {
      pendingCaretRef.current = null;
      const root = pending.side === 'left' ? leftPaneRef.current : rightPaneRef.current;
      const el = root?.querySelector<HTMLTextAreaElement>(
        `textarea[data-diff-input][data-line-no="${pending.lineNo}"]`,
      );
      if (el) {
        el.focus({ preventScroll: true });
        const max = el.value.length;
        const start = Math.min(pending.start, max);
        el.setSelectionRange(start, Math.min(pending.end, max));
        ensureCaretVisible(pending.side, pending.lineNo, start);
      }
      return;
    }
    if (focusRequest && focusRequest.nonce !== lastFocusNonceRef.current) {
      lastFocusNonceRef.current = focusRequest.nonce;
      const root = focusRequest.side === 'left' ? leftPaneRef.current : rightPaneRef.current;
      const el = root?.querySelector<HTMLTextAreaElement>(
        `textarea[data-diff-input][data-line-no="${focusRequest.lineNo}"]`,
      );
      if (el) {
        el.focus({ preventScroll: true });
        const end = el.value.length;
        el.setSelectionRange(end, end);
      }
    }
  }, [rows, displayItems, leftText, rightText, wrap, zoom, focusRequest, diffOnly, ensureCaretVisible]);

  const handlePaneScroll = useCallback(
    (source: Side) => {
      const left = leftPaneRef.current;
      const right = rightPaneRef.current;
      if (!left || !right) return;
      const from = source === 'left' ? left : right;
      const to = source === 'left' ? right : left;
      if (Math.abs(to.scrollTop - from.scrollTop) > 0.5) {
        to.scrollTop = from.scrollTop;
      }
      reportViewport();
    },
    [reportViewport],
  );

  useEffect(() => {
    const request = scrollRequest;
    const left = leftPaneRef.current;
    const right = rightPaneRef.current;
    if (!request || !left || !right) return;
    let cancelled = false;
    let raf = 0;

    const setTop = (top: number) => {
      const max = Math.max(0, left.scrollHeight - left.clientHeight);
      const next = Math.max(0, Math.min(max, top));
      left.scrollTop = next;
      right.scrollTop = next;
      reportViewport();
    };

    const run = (attempt: number) => {
      if (cancelled) return;
      if (request.kind === 'top') {
        setTop(0);
        return;
      }
      if (request.kind === 'ratio') {
        const max = Math.max(0, left.scrollHeight - left.clientHeight);
        setTop(request.ratio * max);
        return;
      }
      let el: Element | null = null;
      if (request.kind === 'block') {
        el =
          leftInnerRef.current?.querySelector(
            `[data-row-index][data-block-index="${request.blockIndex}"]`,
          ) ?? null;
      } else {
        el =
          leftInnerRef.current?.querySelector(`[data-match-index="${request.matchIndex}"]`) ??
          rightInnerRef.current?.querySelector(`[data-match-index="${request.matchIndex}"]`) ??
          null;
      }
      if (!el) {
        if (attempt < 8) raf = requestAnimationFrame(() => run(attempt + 1));
        return;
      }
      const pane = el.closest('.diff-pane') as HTMLElement | null;
      const row = (el.closest('[data-align-key]') as HTMLElement | null) ?? null;
      if (!pane || !row) return;
      const elTop = row.offsetTop;
      const elHeight = row.offsetHeight;
      const viewTop = left.scrollTop;
      const viewHeight = left.clientHeight;
      let target: number;
      if (request.kind === 'block' && request.align === 'nearest') {
        if (elTop < viewTop + 8) target = elTop - 8;
        else if (elTop + elHeight > viewTop + viewHeight - 8) {
          target = elTop + elHeight - viewHeight + 8;
        } else target = viewTop;
      } else {
        target = elTop - (viewHeight - elHeight) / 2;
      }
      setTop(target);
    };

    run(0);
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
    };
  }, [scrollRequest, reportViewport]);

  /* ---------------------------------------------------------------------- */
  /* Direct editing handlers                                                 */
  /* ---------------------------------------------------------------------- */

  const applyEditResult = useCallback(
    (side: Side, result: { text: string; caret: Caret; structural: boolean }) => {
      const base = textRef.current[side];
      if (result.text === base) return;
      textRef.current = { ...textRef.current, [side]: result.text };
      pendingCaretRef.current = {
        side,
        lineNo: result.caret.lineNo,
        start: result.caret.col,
        end: result.caret.col,
        scroll: result.structural,
      };
      onEditText(side, result.text);
    },
    [onEditText],
  );

  const handleLineInput = useCallback(
    (side: Side, lineNo: number, value: string, selectionStart: number) => {
      const base = textRef.current[side];
      const result = applyLineInput(base, lineNo, value, selectionStart);
      if (result.text === base) {
        // A duplicate event after compositionend: keep the caret where it is.
        return;
      }
      applyEditResult(side, result);
    },
    [applyEditResult],
  );

  const handleMergeBackward = useCallback(
    (side: Side, lineNo: number) => {
      const result = mergeLineBackward(textRef.current[side], lineNo);
      if (result) applyEditResult(side, result);
    },
    [applyEditResult],
  );

  const handleMergeForward = useCallback(
    (side: Side, lineNo: number) => {
      const result = mergeLineForward(textRef.current[side], lineNo);
      if (result) applyEditResult(side, result);
    },
    [applyEditResult],
  );

  const handleFocusLine = useCallback(
    (side: Side, lineNo: number, start: number, end: number) => {
      if (!diffOnly) return;
      // Editing a line while equal rows are hidden would make the row vanish
      // mid-typing; exit diff-only first and restore focus afterwards.
      pendingCaretRef.current = { side, lineNo, start, end, scroll: false };
      onEditFocus();
    },
    [diffOnly, onEditFocus],
  );

  /* ---------------------------------------------------------------------- */
  /* Render items (aligned rows + editable ghost lines)                      */
  /* ---------------------------------------------------------------------- */

  const leftGhost = ghostInfo(leftText);
  const rightGhost = ghostInfo(rightText);
  const ghostAt = (ghost: GhostInfo, position: 'leading' | 'trailing') =>
    ghost.position === position;

  const renderItems: RenderItem[] = [];
  if (leftGhost.position === 'leading' || rightGhost.position === 'leading') {
    renderItems.push({ kind: 'ghost', position: 'leading' });
  }
  for (const item of displayItems) {
    if (item.kind === 'row' && item.row.kind === 'eof') continue;
    renderItems.push({ kind: 'display', item });
  }
  if (leftGhost.position === 'trailing' || rightGhost.position === 'trailing') {
    renderItems.push({ kind: 'ghost', position: 'trailing' });
  }
  for (const item of displayItems) {
    if (item.kind === 'row' && item.row.kind === 'eof') {
      renderItems.push({ kind: 'display', item });
    }
  }

  const renderGhostRow = (side: Side, position: 'leading' | 'trailing') => {
    const ghost = side === 'left' ? leftGhost : rightGhost;
    const hasGhost = ghostAt(ghost, position);
    const lineNo = hasGhost ? ghost.lineNo : null;
    const text = side === 'left' ? leftText : rightText;
    const placeholder =
      hasGhost && position === 'leading' && text === '' ? '在此输入或粘贴文本…' : undefined;
    return (
      <RowShell
        key={
          hasGhost
            ? `${side}-line-${lineNo}`
            : `${side}-ghost-filler-${position}`
        }
        side={side}
        kind="ghost"
        lineNo={lineNo}
        rowIndex={null}
        blockIndex={null}
        alignKey={`ghost-${position}`}
        active={false}
        eof={null}
        ghostRole={hasGhost ? 'editable' : 'filler'}
        testId={side === 'left' && hasGhost ? 'diff-ghost-row' : undefined}
      >
        {hasGhost ? (
          <DiffLineEditor
            side={side}
            lineNo={lineNo as number}
            cell={null}
            kind="ghost"
            hits={null}
            wrap={wrap}
            placeholder={placeholder}
            onLineInput={handleLineInput}
            onMergeBackward={handleMergeBackward}
            onMergeForward={handleMergeForward}
            onFocusLine={handleFocusLine}
          />
        ) : null}
      </RowShell>
    );
  };

  const renderPane = (side: Side) => {
    const paneRef = side === 'left' ? leftPaneRef : rightPaneRef;
    const innerRef = side === 'left' ? leftInnerRef : rightInnerRef;
    return (
      <div
        ref={paneRef}
        className={cx('diff-pane', `diff-pane--${side}`)}
        data-testid={`diff-pane-${side}`}
        data-side={side}
        role="region"
        aria-label={side === 'left' ? '左侧文件（可直接编辑）' : '右侧文件（可直接编辑）'}
        onScroll={() => handlePaneScroll(side)}
      >
        <div className={cx('diff-pane-inner', wrap ? 'is-wrap' : 'is-nowrap')} ref={innerRef}>
          {renderItems.map((renderItem) => {
            if (renderItem.kind === 'ghost') {
              return renderGhostRow(side, renderItem.position);
            }
            const item = renderItem.item;
            if (item.kind === 'gap') {
              return (
                <GapRow
                  key={`${side}-gap-${item.gap.key}`}
                  gap={item.gap}
                  side={side}
                  onExpand={onExpandGap}
                />
              );
            }
            const { row, rowIndex } = item;
            const cell = side === 'left' ? row.left : row.right;
            const active =
              activeBlock != null && row.blockIndex != null && row.blockIndex === activeBlock;
            const eof = row.eof ?? { left: false, right: false };
            const rowHits = searchActive ? hits[rowIndex] ?? null : null;
            const sideHits = side === 'left' ? rowHits?.left ?? null : rowHits?.right ?? null;

            if (row.kind === 'eof') {
              return (
                <RowShell
                  key={`${side}-eof`}
                  side={side}
                  kind="eof"
                  lineNo={null}
                  rowIndex={rowIndex}
                  blockIndex={row.blockIndex}
                  alignKey={row.id}
                  active={active}
                  eof={eof}
                  testId={side === 'left' ? 'diff-row' : undefined}
                  onClick={() => {
                    if (row.blockIndex != null) onSelectBlock(row.blockIndex);
                  }}
                >
                  <div data-testid={side === 'left' ? 'diff-eof-row' : undefined}>
                    <EofLine hasNewline={side === 'left' ? eof.left : eof.right} />
                  </div>
                </RowShell>
              );
            }

            if (!cell) {
              return (
                <RowShell
                  key={`${side}-filler-${row.id}`}
                  side={side}
                  kind={row.kind}
                  lineNo={null}
                  rowIndex={rowIndex}
                  blockIndex={row.blockIndex}
                  alignKey={row.id}
                  active={active}
                  eof={null}
                  testId={side === 'left' ? 'diff-row' : undefined}
                  onClick={() => {
                    if (row.blockIndex != null) onSelectBlock(row.blockIndex);
                  }}
                >
                  {null}
                </RowShell>
              );
            }

            return (
              <RowShell
                key={`${side}-line-${cell.lineNo}`}
                side={side}
                kind={row.kind}
                lineNo={cell.lineNo}
                rowIndex={rowIndex}
                blockIndex={row.blockIndex}
                alignKey={row.id}
                active={active}
                eof={null}
                testId={side === 'left' ? 'diff-row' : undefined}
                onClick={() => {
                  if (row.blockIndex != null) onSelectBlock(row.blockIndex);
                }}
              >
                <DiffLineEditor
                  side={side}
                  lineNo={cell.lineNo}
                  cell={cell}
                  kind={row.kind}
                  hits={sideHits}
                  wrap={wrap}
                  onLineInput={handleLineInput}
                  onMergeBackward={handleMergeBackward}
                  onMergeForward={handleMergeForward}
                  onFocusLine={handleFocusLine}
                />
              </RowShell>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <div
      className={cx('diff-table', wrap ? 'is-wrap' : 'is-nowrap')}
      data-testid="diff-table"
      data-wrap={wrap ? 'true' : 'false'}
      data-rows={rows.length}
      data-blocks={blocksCount}
    >
      {identical && stats ? (
        <div className="identical-banner" data-testid="identical-banner" role="status">
          <span className="identical-icon" aria-hidden="true">
            <CheckCircle2 size={19} strokeWidth={1.9} />
          </span>
          <span className="identical-copy">
            <span className="identical-title">两侧内容完全一致</span>
            <span className="identical-sub">
              共 {Math.max(stats.leftLines, stats.rightLines)} 行 · 无差异 · 相似度 100.0%
            </span>
          </span>
          <span className="identical-badge">无需处理</span>
        </div>
      ) : null}

      <div className={cx('diff-panes', wrap ? 'is-wrap' : 'is-nowrap')}>
        {renderPane('left')}
        {renderPane('right')}
        {activeBlock != null ? (
          <div
            ref={pillRef}
            className="block-actions"
            style={{ visibility: 'hidden' }}
            onMouseDown={(event) => event.stopPropagation()}
            onClick={(event) => event.stopPropagation()}
          >
            <button
              type="button"
              className="block-action block-action--left"
              data-testid="block-copy-left"
              aria-label="复制到左侧"
              title={`复制到左侧 (${mod}${alt}←)`}
              onClick={(event) => {
                event.stopPropagation();
                onCopy('right-to-left');
              }}
            >
              <ArrowLeft size={13} strokeWidth={2.2} />
            </button>
            <button
              type="button"
              className="block-action block-action--right"
              data-testid="block-copy-right"
              aria-label="复制到右侧"
              title={`复制到右侧 (${mod}${alt}→)`}
              onClick={(event) => {
                event.stopPropagation();
                onCopy('left-to-right');
              }}
            >
              <ArrowRight size={13} strokeWidth={2.2} />
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
