import { useEffect, useMemo, useRef } from 'react';
import { CheckCircle2, FilePlus2, X } from 'lucide-react';
import type { DiffBlock, DiffStats } from '../../shared/model';
import {
  blockKindLabel,
  blockRangeLabel,
  cx,
} from '../utils/format';

interface DiffSidebarProps {
  blocks: DiffBlock[];
  stats: DiffStats | null;
  activeBlock: number | null;
  hasBoth: boolean;
  onSelectBlock: (index: number) => void;
  onClose: () => void;
}

function kindTone(kind: DiffBlock['kind']): string {
  switch (kind) {
    case 'modify':
      return 'modify';
    case 'delete':
      return 'delete';
    case 'insert':
      return 'insert';
    case 'eof':
      return 'eof';
    default:
      return 'modify';
  }
}

export function DiffSidebar({
  blocks,
  stats,
  activeBlock,
  hasBoth,
  onSelectBlock,
  onClose,
}: DiffSidebarProps) {
  const listRef = useRef<HTMLDivElement>(null);
  const totalBlocks = blocks.length;

  const eofNote = useMemo(() => {
    if (!stats?.eofChanged) return '';
    const eofBlocks = blocks.filter((block) => block.kind === 'eof').length;
    return eofBlocks > 0 ? `含 ${eofBlocks} 处末尾换行差异` : '';
  }, [blocks, stats]);

  // Keep the active difference visible inside the navigator.
  useEffect(() => {
    if (activeBlock == null) return;
    const root = listRef.current;
    if (!root) return;
    const item = root.querySelector<HTMLElement>(`[data-block-index="${activeBlock}"]`);
    item?.scrollIntoView({ block: 'nearest' });
  }, [activeBlock, totalBlocks]);

  const renderPreview = (
    block: DiffBlock,
    side: 'left' | 'right',
    text: string,
  ) => {
    const isLeft = side === 'left';
    return (
      <div className={cx('sidebar-preview', isLeft ? 'is-del' : 'is-add')}>
        <span className="sidebar-preview-mark" aria-hidden="true">
          {isLeft ? '−' : '+'}
        </span>
        <span className="sidebar-preview-text" title={text}>
          {text || '（空行）'}
        </span>
      </div>
    );
  };

  return (
    <aside className="sidebar" data-testid="diff-sidebar" aria-label="差异导航">
      <div className="sidebar-head">
        <div className="sidebar-heading">
          <h2 className="sidebar-title">差异导航</h2>
          <span className="sidebar-count" title={`共 ${totalBlocks} 处差异`}>
            {totalBlocks}
          </span>
        </div>
        <button
          type="button"
          className="icon-btn icon-btn--sm"
          data-testid="sidebar-close"
          aria-label="收起差异列表"
          title="收起差异列表"
          onClick={onClose}
        >
          <X size={15} strokeWidth={2} />
        </button>
      </div>

      <div className="sidebar-stats">
        <div className="stat-card stat-card--add">
          <span className="stat-value">{stats?.added ?? 0}</span>
          <span className="stat-label">新增</span>
        </div>
        <div className="stat-card stat-card--modify">
          <span className="stat-value">{stats?.modified ?? 0}</span>
          <span className="stat-label">修改</span>
        </div>
        <div className="stat-card stat-card--delete">
          <span className="stat-value">{stats?.removed ?? 0}</span>
          <span className="stat-label">删除</span>
        </div>
      </div>
      {eofNote ? <div className="sidebar-eof-note">{eofNote}</div> : null}

      <div className="sidebar-list" ref={listRef} role="list">
        {!hasBoth ? (
          <div className="sidebar-empty">
            <span className="sidebar-empty-icon" aria-hidden="true">
              <FilePlus2 size={20} strokeWidth={1.7} />
            </span>
            <div className="sidebar-empty-title">添加另一侧文件后显示差异</div>
            <div className="sidebar-empty-desc">载入两份文本后，这里会列出每一处改动</div>
          </div>
        ) : blocks.length === 0 ? (
          <div className="sidebar-empty">
            <span className="sidebar-empty-icon sidebar-empty-icon--ok" aria-hidden="true">
              <CheckCircle2 size={21} strokeWidth={1.8} />
            </span>
            <div className="sidebar-empty-title">两侧内容完全一致</div>
            <div className="sidebar-empty-desc">没有需要处理的差异</div>
          </div>
        ) : (
          blocks.map((block) => {
            const active = activeBlock === block.index;
            const isInsert = block.kind === 'insert';
            const isDelete = block.kind === 'delete';
            return (
              <button
                key={block.index}
                type="button"
                role="listitem"
                className={cx(
                  'sidebar-item',
                  `sidebar-item--${kindTone(block.kind)}`,
                  active && 'is-active',
                )}
                data-testid="sidebar-item"
                data-block-index={block.index}
                data-active={active ? 'true' : undefined}
                data-kind={block.kind}
                aria-current={active ? 'true' : undefined}
                aria-label={`第 ${block.index + 1} 处差异，${blockKindLabel(block.kind)}，${blockRangeLabel(block)}`}
                onClick={() => onSelectBlock(block.index)}
              >
                <div className="sidebar-item-head">
                  <span className="sidebar-index">{String(block.index + 1).padStart(2, '0')}</span>
                  <span className={cx('kind-badge', `kind-badge--${kindTone(block.kind)}`)}>
                    {blockKindLabel(block.kind)}
                  </span>
                  <span className="sidebar-range">{blockRangeLabel(block)}</span>
                </div>
                <div className="sidebar-previews">
                  {!isInsert
                    ? renderPreview(block, 'left', block.leftPreview)
                    : null}
                  {!isDelete
                    ? renderPreview(block, 'right', block.rightPreview)
                    : null}
                </div>
              </button>
            );
          })
        )}
      </div>
    </aside>
  );
}
