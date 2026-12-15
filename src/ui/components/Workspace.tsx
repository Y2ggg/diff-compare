import { FolderOpen, Pencil, ArrowLeftRight, FileText } from 'lucide-react';
import { altKeyLabel, modKeyLabel } from '../../platform';
import type {
  CopyDirection,
  DiffBlock,
  DiffOptions,
  DiffResult,
  DiffRow,
  DiffStats,
} from '../../shared/model';
import type {
  DisplayItem,
  DocsState,
  EditingState,
  ScrollRequest,
  Side,
  ViewportMetrics,
} from '../types';
import type { RowHits } from '../utils/search';
import { sideLabel } from '../utils/format';
import { DiffSidebar } from './DiffSidebar';
import { DiffTable } from './DiffTable';
import { FileBar } from './FileBar';
import { InlineEditor } from './InlineEditor';
import { OverviewRail } from './OverviewRail';
import { SearchBar } from './SearchBar';
import { Toolbar } from './Toolbar';

export interface WorkspaceHandlers {
  onOpen: (side: Side) => void;
  onEdit: (side: Side) => void;
  onSave: (side: Side) => void;
  onSwap: () => void;
  onDropFiles: (side: Side, files: File[]) => void;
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
  onSelectBlock: (index: number) => void;
  onSelectBlockFromRow: (index: number) => void;
  onCopy: (direction: CopyDirection) => void;
  onExpandGap: (key: string) => void;
  onViewportChange: (metrics: ViewportMetrics) => void;
  onJumpRatio: (ratio: number) => void;
  onSearchQueryChange: (value: string) => void;
  onSearchToggleCase: () => void;
  onSearchNext: () => void;
  onSearchPrev: () => void;
  onSearchClose: () => void;
}

interface WorkspaceProps {
  docs: DocsState;
  diff: DiffResult | null;
  rows: DiffRow[];
  blocks: DiffBlock[];
  stats: DiffStats | null;
  displayItems: DisplayItem[];
  options: DiffOptions;
  diffOnly: boolean;
  wrap: boolean;
  sidebarOpen: boolean;
  activeBlock: number | null;
  activeBlockFirstRow: number;
  hits: RowHits[];
  searchOpen: boolean;
  searchQuery: string;
  searchCase: boolean;
  searchCount: number;
  searchActiveIndex: number;
  searchFocusTick: number;
  scrollRequest: ScrollRequest | null;
  viewport: ViewportMetrics;
  blockPositions: Map<number, { start: number; span: number }>;
  zoom: number;
  editing: EditingState | null;
  onEditDraftChange: (side: Side, value: string) => void;
  onEditApply: () => void;
  onEditCancel: () => void;
  handlers: WorkspaceHandlers;
}

function WaitingState({
  waitingSide,
  loadedSide,
  loadedName,
  onOpen,
  onEdit,
}: {
  waitingSide: Side;
  loadedSide: Side;
  loadedName: string;
  onOpen: () => void;
  onEdit: () => void;
}) {
  const mod = modKeyLabel();
  const alt = altKeyLabel();
  const waitingText = sideLabel(waitingSide);
  const loadedText = sideLabel(loadedSide);
  const shortcut = waitingSide === 'left' ? `${mod}O` : `${mod}⇧O`;

  return (
    <div className="diff-placeholder" data-testid="waiting-state">
      <div className="placeholder-art" aria-hidden="true">
        <span className="placeholder-ring placeholder-ring--outer" />
        <span className="placeholder-ring placeholder-ring--inner" />
        <span className="placeholder-icon">
          {waitingSide === 'right' ? (
            <ArrowLeftRight size={26} strokeWidth={1.7} />
          ) : (
            <ArrowLeftRight size={26} strokeWidth={1.7} />
          )}
        </span>
        <span className="placeholder-dot placeholder-dot--a" />
        <span className="placeholder-dot placeholder-dot--b" />
      </div>
      <h2 className="placeholder-title">
        添加{waitingText}文件开始对比
      </h2>
      <p className="placeholder-desc">
        已载入{loadedText}「{loadedName}」。选择或拖入{waitingText}文件，即可开始逐行对齐与高亮。
      </p>
      <div className="placeholder-actions">
        <button
          type="button"
          className="btn btn--primary"
          data-testid="waiting-open"
          onClick={onOpen}
        >
          <FolderOpen size={15} strokeWidth={1.9} />
          选择{waitingText}文件
        </button>
        <button
          type="button"
          className="btn btn--outline"
          data-testid="waiting-edit"
          onClick={onEdit}
        >
          <Pencil size={14} strokeWidth={1.8} />
          在对比区编辑{loadedText}文本
        </button>
      </div>
      <div className="placeholder-hint">
        <kbd className="kbd">{shortcut}</kbd>
        <span>打开{waitingText}文件</span>
        <span className="placeholder-hint-sep" aria-hidden="true" />
        <span>也可将文件直接拖入窗口</span>
        <span className="placeholder-hint-sep" aria-hidden="true" />
        <kbd className="kbd">{alt}↓</kbd>
        <span>载入后逐处查看差异</span>
      </div>
    </div>
  );
}

function EmptyDocsState({
  onEdit,
}: {
  onEdit: (side: Side) => void;
}) {
  return (
    <div className="diff-placeholder" data-testid="empty-state">
      <div className="placeholder-art" aria-hidden="true">
        <span className="placeholder-ring placeholder-ring--outer" />
        <span className="placeholder-ring placeholder-ring--inner" />
        <span className="placeholder-icon">
          <FileText size={26} strokeWidth={1.7} />
        </span>
        <span className="placeholder-dot placeholder-dot--a" />
        <span className="placeholder-dot placeholder-dot--b" />
      </div>
      <h2 className="placeholder-title">两侧文档均为空</h2>
      <p className="placeholder-desc">
        点击下方按钮直接在对比区输入内容，或把文本文件拖入窗口。
      </p>
      <div className="placeholder-actions">
        <button
          type="button"
          className="btn btn--primary"
          data-testid="empty-edit-left"
          onClick={() => onEdit('left')}
        >
          <Pencil size={14} strokeWidth={1.8} />
          直接编辑文本
        </button>
      </div>
    </div>
  );
}

export function Workspace({
  docs,
  diff,
  rows,
  blocks,
  stats,
  displayItems,
  options,
  diffOnly,
  wrap,
  sidebarOpen,
  activeBlock,
  activeBlockFirstRow,
  hits,
  searchOpen,
  searchQuery,
  searchCase,
  searchCount,
  searchActiveIndex,
  searchFocusTick,
  scrollRequest,
  viewport,
  blockPositions,
  zoom,
  editing,
  onEditDraftChange,
  onEditApply,
  onEditCancel,
  handlers,
}: WorkspaceProps) {
  const { left, right } = docs;
  const hasBoth = Boolean(left && right);
  const canCompare = hasBoth && Boolean(diff);
  const bothEmpty = hasBoth && left!.text === '' && right!.text === '';
  const showTable = canCompare && rows.length > 0;
  const waitingSide: Side | null = !hasBoth ? (left ? 'right' : right ? 'left' : null) : null;
  const loadedSide: Side | null = left ? 'left' : right ? 'right' : null;
  const canMerge = canCompare && activeBlock != null && blocks[activeBlock] != null;
  const searchActive = searchOpen && searchQuery.length > 0;

  return (
    <div className="workspace">
      <FileBar
        left={left}
        right={right}
        editing={Boolean(editing)}
        onOpen={handlers.onOpen}
        onEdit={handlers.onEdit}
        onSave={handlers.onSave}
        onSwap={handlers.onSwap}
        onDropFiles={handlers.onDropFiles}
      />

      {editing ? (
        <InlineEditor
          editing={editing}
          left={left}
          right={right}
          onChange={onEditDraftChange}
          onApply={onEditApply}
          onCancel={onEditCancel}
        />
      ) : (
        <>
      <Toolbar
        canCompare={canCompare}
        blocksCount={blocks.length}
        activeBlock={activeBlock}
        canMerge={canMerge}
        options={options}
        diffOnly={diffOnly}
        wrap={wrap}
        sidebarOpen={sidebarOpen}
        onPrev={handlers.onPrev}
        onNext={handlers.onNext}
        onCopyRight={handlers.onCopyRight}
        onCopyLeft={handlers.onCopyLeft}
        onToggleDiffOnly={handlers.onToggleDiffOnly}
        onToggleIgnoreCase={handlers.onToggleIgnoreCase}
        onToggleIgnoreWhitespace={handlers.onToggleIgnoreWhitespace}
        onToggleWrap={handlers.onToggleWrap}
        onToggleSidebar={handlers.onToggleSidebar}
        onExportHtml={handlers.onExportHtml}
        onExportPatch={handlers.onExportPatch}
      />

      <div className="workspace-body">
        <div className="diff-area">
          {showTable && diff ? (
            <DiffTable
              rows={rows}
              displayItems={displayItems}
              stats={stats}
              activeBlock={activeBlock}
              activeBlockFirstRow={activeBlockFirstRow}
              wrap={wrap}
              zoom={zoom}
              hits={hits}
              searchActive={searchActive}
              scrollRequest={scrollRequest}
              onSelectBlock={handlers.onSelectBlockFromRow}
              onCopy={handlers.onCopy}
              onExpandGap={handlers.onExpandGap}
              onViewportChange={handlers.onViewportChange}
            />
          ) : waitingSide && loadedSide ? (
            <div className="diff-scroll diff-scroll--placeholder">
              <WaitingState
                waitingSide={waitingSide}
                loadedSide={loadedSide}
                loadedName={(left ?? right)!.name}
                onOpen={() => handlers.onOpen(waitingSide)}
                onEdit={() => handlers.onEdit(loadedSide)}
              />
            </div>
          ) : bothEmpty || hasBoth ? (
            <div className="diff-scroll diff-scroll--placeholder">
              <EmptyDocsState onEdit={handlers.onEdit} />
            </div>
          ) : (
            <div className="diff-scroll diff-scroll--placeholder">
              <EmptyDocsState onEdit={handlers.onEdit} />
            </div>
          )}

          {searchOpen && canCompare ? (
            <SearchBar
              query={searchQuery}
              caseSensitive={searchCase}
              count={searchCount}
              activeIndex={searchActiveIndex}
              focusTick={searchFocusTick}
              onQueryChange={handlers.onSearchQueryChange}
              onToggleCase={handlers.onSearchToggleCase}
              onNext={handlers.onSearchNext}
              onPrev={handlers.onSearchPrev}
              onClose={handlers.onSearchClose}
            />
          ) : null}
        </div>

        <OverviewRail
          blocks={blocks}
          blockPositions={blockPositions}
          totalItems={displayItems.length}
          activeBlock={activeBlock}
          viewport={viewport}
          onSelectBlock={handlers.onSelectBlock}
          onJumpRatio={handlers.onJumpRatio}
        />

        {sidebarOpen ? (
          <DiffSidebar
            blocks={blocks}
            stats={stats}
            activeBlock={activeBlock}
            hasBoth={canCompare}
            onSelectBlock={handlers.onSelectBlock}
            onClose={handlers.onToggleSidebar}
          />
        ) : null}
      </div>
        </>
      )}
    </div>
  );
}
