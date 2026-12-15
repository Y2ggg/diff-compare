import { useRef, type MouseEvent } from 'react';
import type { DiffBlock } from '../../shared/model';
import type { ViewportMetrics } from '../types';
import { blockKindLabel, blockRangeLabel, cx } from '../utils/format';

interface OverviewRailProps {
  blocks: DiffBlock[];
  /** First rendered item index for each block, keyed by block index. */
  blockPositions: Map<number, { start: number; span: number }>;
  totalItems: number;
  activeBlock: number | null;
  viewport: ViewportMetrics;
  onSelectBlock: (index: number) => void;
  onJumpRatio: (ratio: number) => void;
}

export function OverviewRail({
  blocks,
  blockPositions,
  totalItems,
  activeBlock,
  viewport,
  onSelectBlock,
  onJumpRatio,
}: OverviewRailProps) {
  const trackRef = useRef<HTMLDivElement>(null);

  const scrollable = viewport.scrollHeight > viewport.height + 2;
  // The minimap thumb is only meaningful when there is something to scroll;
  // hide it for identical/short documents to keep the rail quiet.
  const hasViewport =
    blocks.length > 0 && scrollable && viewport.height > 0 && totalItems > 0;
  let thumbTop = 0;
  let thumbHeight = 0;
  if (hasViewport) {
    const scrollable = Math.max(1, viewport.scrollHeight - viewport.height);
    const ratioHeight = Math.min(1, viewport.height / viewport.scrollHeight);
    const ratioTop = Math.max(0, Math.min(1, viewport.top / scrollable));
    thumbHeight = Math.max(4, ratioHeight * 100);
    thumbTop = Math.min(100 - thumbHeight, ratioTop * (100 - thumbHeight));
  }

  const handleTrackClick = (event: MouseEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement | null;
    if (target?.closest('[data-testid="overview-mark"]')) return;
    const track = trackRef.current;
    if (!track) return;
    const rect = track.getBoundingClientRect();
    if (rect.height <= 0) return;
    const ratio = Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height));
    if (blocks.length === 0) {
      onJumpRatio(ratio);
      return;
    }
    // Jump to the block nearest to the clicked position.
    let best = blocks[0].index;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (const block of blocks) {
      const pos = blockPositions.get(block.index);
      if (!pos || totalItems <= 0) continue;
      const center = (pos.start + Math.max(1, pos.span) / 2) / totalItems;
      const distance = Math.abs(center - ratio);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = block.index;
      }
    }
    onSelectBlock(best);
  };

  return (
    <aside
      className="overview-rail"
      data-testid="overview"
      aria-label="差异概览"
      onClick={handleTrackClick}
    >
      <div className="overview-track" ref={trackRef}>
        {hasViewport ? (
          <span
            className="overview-thumb"
            style={{ top: `${thumbTop}%`, height: `${thumbHeight}%` }}
            aria-hidden="true"
          />
        ) : null}
        {blocks.map((block) => {
          const pos = blockPositions.get(block.index);
          if (!pos || totalItems <= 0) return null;
          const rawTop = (pos.start / totalItems) * 100;
          const rawHeight = (Math.max(1, pos.span) / totalItems) * 100;
          const height = Math.max(rawHeight, 2.4);
          const top = Math.max(0, Math.min(100 - Math.min(height, 100), rawTop));
          const active = activeBlock === block.index;
          const label = `${blockKindLabel(block.kind)} · ${blockRangeLabel(block)}`;
          return (
            <button
              key={block.index}
              type="button"
              className={cx(
                'overview-mark',
                `overview-mark--${block.kind}`,
                active && 'is-active',
              )}
              style={{ top: `${top}%`, height: `${Math.min(height, 100)}%` }}
              data-testid="overview-mark"
              data-block-index={block.index}
              data-active={active ? 'true' : undefined}
              aria-label={`跳到第 ${block.index + 1} 处差异：${label}`}
              title={`${block.index + 1}. ${label}`}
              onClick={(event) => {
                event.stopPropagation();
                onSelectBlock(block.index);
              }}
            />
          );
        })}
      </div>
    </aside>
  );
}
