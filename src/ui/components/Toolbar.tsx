import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Download,
  FileCode2,
  FileDiff,
  PanelRight,
} from 'lucide-react';
import { altKeyLabel, modKeyLabel } from '../../platform';
import type { DiffOptions } from '../../shared/model';
import { cx } from '../utils/format';

interface ToolbarProps {
  canCompare: boolean;
  blocksCount: number;
  activeBlock: number | null;
  canMerge: boolean;
  options: DiffOptions;
  diffOnly: boolean;
  wrap: boolean;
  sidebarOpen: boolean;
  onPrev: () => void;
  onNext: () => void;
  onCopyRight: () => void;
  onCopyLeft: () => void;
  onToggleDiffOnly: () => void;
  onToggleIgnoreCase: () => void;
  onToggleIgnoreWhitespace: () => void;
  onToggleWrap: () => void;
  onToggleSidebar: () => void;
  onExportHtml: () => void;
  onExportPatch: () => void;
}

export function Toolbar({
  canCompare,
  blocksCount,
  activeBlock,
  canMerge,
  options,
  diffOnly,
  wrap,
  sidebarOpen,
  onPrev,
  onNext,
  onCopyRight,
  onCopyLeft,
  onToggleDiffOnly,
  onToggleIgnoreCase,
  onToggleIgnoreWhitespace,
  onToggleWrap,
  onToggleSidebar,
  onExportHtml,
  onExportPatch,
}: ToolbarProps) {
  const mod = modKeyLabel();
  const alt = altKeyLabel();
  const [exportOpen, setExportOpen] = useState(false);
  const exportRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!exportOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (exportRef.current && !exportRef.current.contains(event.target as Node)) {
        setExportOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setExportOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [exportOpen]);

  const navDisabled = !canCompare || blocksCount === 0;
  const counterText = blocksCount === 0 ? '0 / 0' : activeBlock == null ? `– / ${blocksCount}` : `${activeBlock + 1} / ${blocksCount}`;
  const counterLabel =
    blocksCount === 0
      ? '共 0 处差异'
      : activeBlock == null
        ? `共 ${blocksCount} 处差异`
        : `第 ${activeBlock + 1} 处差异，共 ${blocksCount} 处`;

  const handleExport = (kind: 'html' | 'patch') => {
    setExportOpen(false);
    if (kind === 'html') onExportHtml();
    else onExportPatch();
  };

  return (
    <div className="toolbar" role="toolbar" aria-label="对比工具栏">
      <div className="toolbar-group toolbar-group--nav">
        <button
          type="button"
          className="icon-btn"
          data-testid="prev-diff"
          aria-label="上一处差异"
          title={`上一处差异 (${alt}↑ / ⇧F7)`}
          disabled={navDisabled}
          onClick={onPrev}
        >
          <ChevronUp size={17} strokeWidth={2} />
        </button>
        <span
          className={cx('diff-counter', navDisabled && 'is-disabled')}
          data-testid="diff-counter"
          aria-label={counterLabel}
          aria-live="polite"
          title={counterLabel}
        >
          {counterText}
        </span>
        <button
          type="button"
          className="icon-btn"
          data-testid="next-diff"
          aria-label="下一处差异"
          title={`下一处差异 (${alt}↓ / F7)`}
          disabled={navDisabled}
          onClick={onNext}
        >
          <ChevronDown size={17} strokeWidth={2} />
        </button>
      </div>

      <span className="toolbar-sep" aria-hidden="true" />

      <div className="toolbar-group toolbar-group--merge">
        <button
          type="button"
          className="btn btn--toolbar btn--merge-left"
          data-testid="copy-to-left"
          aria-label="复制到左侧"
          title={`用右侧当前差异替换左侧 (${mod}${alt}←)`}
          disabled={!canMerge}
          onClick={onCopyLeft}
        >
          <ArrowLeft size={14} strokeWidth={2} />
          <span>复制到左侧</span>
        </button>
        <button
          type="button"
          className="btn btn--toolbar btn--merge-right"
          data-testid="copy-to-right"
          aria-label="复制到右侧"
          title={`用左侧当前差异替换右侧 (${mod}${alt}→)`}
          disabled={!canMerge}
          onClick={onCopyRight}
        >
          <ArrowRight size={14} strokeWidth={2} />
          <span>复制到右侧</span>
        </button>
      </div>

      <span className="toolbar-sep" aria-hidden="true" />

      <div className="toolbar-group toolbar-group--options" role="group" aria-label="对比选项">
        <button
          type="button"
          className={cx('toggle', diffOnly && 'is-active')}
          data-testid="toggle-diff-only"
          aria-pressed={diffOnly}
          title={`仅显示差异，折叠相同内容 (${mod}⇧D)`}
          onClick={onToggleDiffOnly}
        >
          仅显示差异
        </button>
        <button
          type="button"
          className={cx('toggle', options.ignoreCase && 'is-active')}
          data-testid="toggle-ignore-case"
          aria-pressed={options.ignoreCase}
          title="忽略大小写差异"
          onClick={onToggleIgnoreCase}
        >
          忽略大小写
        </button>
        <button
          type="button"
          className={cx('toggle', options.ignoreWhitespace && 'is-active')}
          data-testid="toggle-ignore-whitespace"
          aria-pressed={options.ignoreWhitespace}
          title="忽略行首尾空白，并将连续空白视为一个"
          onClick={onToggleIgnoreWhitespace}
        >
          忽略空白
        </button>
        <button
          type="button"
          className={cx('toggle', wrap && 'is-active')}
          data-testid="toggle-wrap"
          aria-pressed={wrap}
          title={`自动换行 (${mod}${alt}W)`}
          onClick={onToggleWrap}
        >
          自动换行
        </button>
      </div>

      <div className="toolbar-spacer" />

      <div className="toolbar-group toolbar-group--right">
        <button
          type="button"
          className={cx('btn btn--toolbar btn--sidebar-toggle', sidebarOpen && 'is-active')}
          data-testid="toggle-sidebar"
          aria-label="差异列表"
          aria-pressed={sidebarOpen}
          title={`${sidebarOpen ? '收起' : '展开'}差异列表 (${mod}B)`}
          onClick={onToggleSidebar}
        >
          <PanelRight size={15} strokeWidth={1.9} />
          <span>差异列表</span>
        </button>
        <div className="export-wrap" ref={exportRef}>
          <button
            type="button"
            className={cx('btn btn--toolbar btn--export', exportOpen && 'is-open')}
            data-testid="export-menu"
            aria-label="导出"
            aria-haspopup="menu"
            aria-expanded={exportOpen}
            title={canCompare ? '导出对比报告或补丁' : '两侧都载入后才能导出'}
            disabled={!canCompare}
            onClick={() => setExportOpen((open) => !open)}
          >
            <Download size={14.5} strokeWidth={1.9} />
            <span>导出</span>
            <ChevronDown size={13} strokeWidth={2} className="export-caret" />
          </button>
          {exportOpen ? (
            <div className="export-menu" role="menu" aria-label="导出选项">
              <button
                type="button"
                role="menuitem"
                className="export-item"
                data-testid="export-html"
                onClick={() => handleExport('html')}
              >
                <span className="export-item-icon" aria-hidden="true">
                  <FileCode2 size={16} strokeWidth={1.8} />
                </span>
                <span className="export-item-copy">
                  <span className="export-item-title">导出 HTML 对比报告</span>
                  <span className="export-item-desc">含统计、图例与词级高亮，可直接分享</span>
                </span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="export-item"
                data-testid="export-patch"
                onClick={() => handleExport('patch')}
              >
                <span className="export-item-icon" aria-hidden="true">
                  <FileDiff size={16} strokeWidth={1.8} />
                </span>
                <span className="export-item-copy">
                  <span className="export-item-title">导出 Unified Diff (.patch)</span>
                  <span className="export-item-desc">标准补丁格式，可交给 git apply / patch</span>
                </span>
              </button>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
