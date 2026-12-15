import { Minus, Plus } from 'lucide-react';
import type { DiffResult } from '../../shared/model';
import { countLines } from '../../lib';
import { modKeyLabel } from '../../platform';
import type { DocState, DocsState } from '../types';
import { cx } from '../utils/format';

interface StatusbarProps {
  docs: DocsState;
  diff: DiffResult | null;
  zoom: number;
  editingLabel?: string | null;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onZoomReset: () => void;
}

function buildSummary(docs: DocsState, diff: DiffResult | null): string {
  const { left, right } = docs;
  if (!left && !right) return '就绪 · 打开两份文本开始对比';
  if (!left || !right) {
    const doc: DocState = (left ?? right) as DocState;
    const sideText = left ? '左侧' : '右侧';
    const waitText = left ? '等待右侧文件' : '等待左侧文件';
    return `已载入${sideText} · 共 ${countLines(doc.text)} 行 · ${waitText}`;
  }
  if (!diff) return '正在计算差异…';
  const { stats } = diff;
  const similarity = `${(stats.similarity * 100).toFixed(1)}%`;
  // "共 N 行" reflects the compared documents (aligned filler rows excluded).
  const fileLines = Math.max(stats.leftLines, stats.rightLines);
  return `共 ${fileLines} 行 · ${stats.blocks} 处差异 · 相似度 ${similarity}`;
}

export function Statusbar({
  docs,
  diff,
  zoom,
  editingLabel,
  onZoomIn,
  onZoomOut,
  onZoomReset,
}: StatusbarProps) {
  const mod = modKeyLabel();
  const summary = editingLabel || buildSummary(docs, diff);
  const hasAny = Boolean(editingLabel || docs.left || docs.right);

  return (
    <footer className="statusbar" data-testid="statusbar">
      <div className="statusbar-left">
        <span className={cx('status-dot', hasAny && 'is-active', editingLabel && 'is-editing')} aria-hidden="true" />
        <span className="status-summary" title={summary}>
          {summary}
        </span>
      </div>
      <div className="statusbar-right">
        <span className="statusbar-hint" aria-hidden="true">
          代码缩放
        </span>
        <div className="zoom-controls" role="group" aria-label="代码字号缩放">
          <button
            type="button"
            className="zoom-btn"
            data-testid="zoom-out"
            aria-label="缩小代码字号"
            title={`缩小 (${mod}-)`}
            onClick={onZoomOut}
            disabled={zoom <= 80}
          >
            <Minus size={13} strokeWidth={2} />
          </button>
          <button
            type="button"
            className={cx('zoom-value', zoom !== 100 && 'is-custom')}
            data-testid="zoom-reset"
            aria-label={`当前缩放 ${zoom}%，点击重置为 100%`}
            title={`重置缩放 (${mod}0)`}
            onClick={onZoomReset}
          >
            {zoom}%
          </button>
          <button
            type="button"
            className="zoom-btn"
            data-testid="zoom-in"
            aria-label="放大代码字号"
            title={`放大 (${mod}=)`}
            onClick={onZoomIn}
            disabled={zoom >= 150}
          >
            <Plus size={13} strokeWidth={2} />
          </button>
        </div>
      </div>
    </footer>
  );
}
