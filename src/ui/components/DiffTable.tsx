import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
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
import type { RowHit, RowHits } from '../utils/search';
import { cx } from '../utils/format';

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
  onSelectBlock: (index: number) => void;
  onCopy: (direction: CopyDirection) => void;
  onExpandGap: (key: string) => void;
  onViewportChange: (metrics: ViewportMetrics) => void;
}

function CellContent({
  cell,
  kind,
  hits,
}: {
  cell: DiffCell;
  kind: DiffRowKind;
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

interface RowProps {
  row: DiffRow;
  rowIndex: number;
  side: Side;
  hits: RowHits | null;
  searchActive: boolean;
  active: boolean;
  eof: EofInfo;
  onSelect: (blockIndex: number) => void;
}

function DiffSideRow({
  row,
  rowIndex,
  side,
  hits,
  searchActive,
  active,
  eof,
  onSelect,
}: RowProps) {
  const cell = side === 'left' ? row.left : row.right;
  const rowHits = searchActive ? hits : undefined;
  const sideHits = side === 'left' ? rowHits?.left ?? null : rowHits?.right ?? null;
  const isEof = row.kind === 'eof';

  return (
    <div
      className={cx('diff-row', `diff-row--${row.kind}`, active && 'is-active')}
      data-testid={side === 'left' ? 'diff-row' : undefined}
      data-row-kind={row.kind}
      data-block-index={row.blockIndex == null ? '' : String(row.blockIndex)}
      data-row-index={rowIndex}
      data-align-key={row.id}
      data-active={active ? 'true' : undefined}
      data-eof-left={isEof ? String(eof.left) : undefined}
      data-eof-right={isEof ? String(eof.right) : undefined}
      onClick={() => {
        if (row.blockIndex != null) onSelect(row.blockIndex);
      }}
    >
      <div
        className={cx('diff-gutter', `diff-gutter--${side}`, cell == null && 'is-empty')}
        aria-hidden="true"
      >
        {cell ? cell.lineNo : ''}
      </div>
      <div className={cx('diff-cell', `diff-cell--${side}`)}>
        {isEof ? (
          <div data-testid={side === 'left' ? 'diff-eof-row' : undefined}>
            <EofLine hasNewline={side === 'left' ? eof.left : eof.right} />
          </div>
        ) : cell ? (
          <div className="diff-line-text">
            <CellContent cell={cell} kind={row.kind} hits={sideHits} />
          </div>
        ) : null}
      </div>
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

  // Re-measure after any layout-affecting render (rows, wrap mode, zoom, fonts).
  useLayoutEffect(() => {
    measureRows();
    return () => {
      if (measureRafRef.current) {
        cancelAnimationFrame(measureRafRef.current);
        measureRafRef.current = 0;
      }
    };
  }, [displayItems, rows, wrap, zoom, measureRows]);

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

  // Keep the floating block-action pill aligned with the active block's first row.
  useLayoutEffect(() => {
    updatePill();
  }, [activeBlock, activeBlockFirstRow, displayItems, wrap, zoom, updatePill]);

  const handlePaneScroll = useCallback(
    (source: Side) => {
      const left = leftPaneRef.current;
      const right = rightPaneRef.current;
      if (!left || !right) return;
      const from = source === 'left' ? left : right;
      const to = source === 'left' ? right : left;
      if (Math.abs(to.scrollTop - from.scrollTop) > 0.5) {
        // Vertical position is shared; horizontal scroll is intentionally NOT
        // synchronized, so each pane keeps its own position while both stay visible.
        to.scrollTop = from.scrollTop;
      }
      reportViewport();
    },
    [reportViewport],
  );

  // Imperative vertical scroll requests (navigation, search, overview, merges).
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
        aria-label={side === 'left' ? '左侧文件' : '右侧文件'}
        onScroll={() => handlePaneScroll(side)}
      >
        <div className={cx('diff-pane-inner', wrap ? 'is-wrap' : 'is-nowrap')} ref={innerRef}>
          {displayItems.map((item) => {
            if (item.kind === 'gap') {
              return (
                <GapRow key={`${side}-${item.gap.key}`} gap={item.gap} side={side} onExpand={onExpandGap} />
              );
            }
            const { row, rowIndex } = item;
            const active =
              activeBlock != null && row.blockIndex != null && row.blockIndex === activeBlock;
            const eof = row.eof ?? { left: false, right: false };
            return (
              <DiffSideRow
                key={`${side}-${row.id}`}
                row={row}
                rowIndex={rowIndex}
                side={side}
                hits={hits[rowIndex] ?? null}
                searchActive={searchActive}
                active={active}
                eof={eof}
                onSelect={onSelectBlock}
              />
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
