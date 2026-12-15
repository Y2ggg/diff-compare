import { useState, type DragEvent } from 'react';
import {
  ArrowLeftRight,
  FilePlus2,
  FileText,
  FolderOpen,
  Pencil,
  Save,
} from 'lucide-react';
import { countLines } from '../../lib';
import { isElectron, modKeyLabel } from '../../platform';
import type { Side } from '../../shared/contracts';
import type { DocState } from '../types';
import {
  byteLength,
  cx,
  docSourceLabel,
  eolLabel,
  formatBytes,
  isDirty,
  sideLabel,
} from '../utils/format';

interface FileBarProps {
  left: DocState | null;
  right: DocState | null;
  editing?: boolean;
  onOpen: (side: Side) => void;
  onEdit: (side: Side) => void;
  onSave: (side: Side) => void;
  onSwap: () => void;
  onDropFiles: (side: Side, files: File[]) => void;
}

interface FileCardProps {
  side: Side;
  doc: DocState | null;
  editing: boolean;
  onOpen: (side: Side) => void;
  onEdit: (side: Side) => void;
  onSave: (side: Side) => void;
  onDropFiles: (side: Side, files: File[]) => void;
}

function FileCard({ side, doc, editing, onOpen, onEdit, onSave, onDropFiles }: FileCardProps) {
  const [dragOver, setDragOver] = useState(false);
  const mod = modKeyLabel();
  const sideText = sideLabel(side);

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    if (editing) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
    if (!dragOver) setDragOver(true);
  };
  const handleDragLeave = (event: DragEvent<HTMLDivElement>) => {
    const next = event.relatedTarget as Node | null;
    if (next && event.currentTarget.contains(next)) return;
    setDragOver(false);
  };
  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setDragOver(false);
    if (editing) return;
    const files = Array.from(event.dataTransfer.files || []);
    if (files.length) onDropFiles(side, files);
  };

  const dragProps = {
    onDragOver: handleDragOver,
    onDragEnter: handleDragOver,
    onDragLeave: handleDragLeave,
    onDrop: handleDrop,
  };

  if (!doc) {
    return (
      <div
        className={cx('file-card file-card--empty', dragOver && 'is-dragover')}
        data-testid={`file-card-${side}`}
        data-dirty="false"
        data-side={side}
        {...dragProps}
      >
        <button
          type="button"
          className="file-empty-btn"
          data-testid={`open-${side}`}
          aria-label={`选择或拖入${sideText}文件`}
          disabled={editing}
          onClick={() => onOpen(side)}
        >
          <span className="file-empty-icon" aria-hidden="true">
            <FilePlus2 size={19} strokeWidth={1.8} />
          </span>
          <span className="file-empty-copy">
            <span className="file-empty-title">选择或拖入{sideText}文件</span>
            <span className="file-empty-sub">点击选择，或将文件拖到此区域</span>
          </span>
          <span className="file-empty-arrow" aria-hidden="true">
            <FolderOpen size={15} strokeWidth={1.8} />
          </span>
        </button>
      </div>
    );
  }

  const dirty = isDirty(doc);
  const lines = countLines(doc.text);
  const sizeBytes = dirty ? byteLength(doc.text) : doc.size;
  const source = docSourceLabel(doc, isElectron);
  const sourceTitle = doc.path || source;
  const meta = `${doc.encoding} · ${eolLabel(doc.eol)} · ${lines} 行 · ${formatBytes(sizeBytes)}`;

  return (
    <div
      className={cx('file-card', dragOver && 'is-dragover', dirty && 'is-dirty')}
      data-testid={`file-card-${side}`}
      data-dirty={dirty ? 'true' : 'false'}
      data-side={side}
      {...dragProps}
    >
      <span className="file-icon" aria-hidden="true">
        <FileText size={18} strokeWidth={1.8} />
      </span>
      <div className="file-main">
        <div className="file-name-row">
          <span className="file-name" title={doc.name}>
            {doc.name}
          </span>
          {dirty ? (
            <span className="dirty-pill" title="有未保存的修改">
              <i aria-hidden="true" />
              未保存
            </span>
          ) : null}
          {doc.bom ? (
            <span className="file-badge" title="文件以 BOM 开头">
              BOM
            </span>
          ) : null}
        </div>
        <div className="file-path" title={sourceTitle}>
          {source}
        </div>
        <div className="file-meta" title={`${meta}${doc.path ? `\n${doc.path}` : ''}`}>
          {meta}
        </div>
      </div>
      <div className="file-actions">
        <button
          type="button"
          className="icon-btn icon-btn--sm"
          data-testid={`open-${side}`}
          aria-label={`更换${sideText}文件`}
          title={`更换${sideText}文件 (${side === 'left' ? `${mod}O` : `${mod}⇧O`})`}
          disabled={editing}
          onClick={() => onOpen(side)}
        >
          <FolderOpen size={15} strokeWidth={1.8} />
        </button>
        <button
          type="button"
          className="icon-btn icon-btn--sm"
          data-testid={`edit-${side}`}
          aria-label={`编辑${sideText}文本`}
          title={editing ? '正在编辑文本' : `在对比区编辑${sideText}文本`}
          disabled={editing}
          onClick={() => onEdit(side)}
        >
          <Pencil size={14.5} strokeWidth={1.8} />
        </button>
        <button
          type="button"
          className={cx('icon-btn icon-btn--sm', 'save-btn', dirty && 'is-dirty')}
          data-testid={`save-${side}`}
          data-dirty={dirty ? 'true' : 'false'}
          aria-label={`保存${sideText}文件`}
          title={
            editing
              ? '请先完成编辑再保存'
              : dirty
                ? `保存${sideText}文件 (${mod}S) · 有未保存的修改`
                : `保存${sideText}文件 (${mod}S)`
          }
          disabled={editing}
          onClick={() => onSave(side)}
        >
          <Save size={15} strokeWidth={1.8} />
          {dirty ? <span className="save-dot" aria-hidden="true" /> : null}
        </button>
      </div>
    </div>
  );
}

export function FileBar({
  left,
  right,
  editing = false,
  onOpen,
  onEdit,
  onSave,
  onSwap,
  onDropFiles,
}: FileBarProps) {
  const mod = modKeyLabel();
  const canSwap = Boolean(left && right) && !editing;

  return (
    <div className={cx('filebar', editing && 'is-editing')} data-editing={editing ? 'true' : 'false'}>
      <FileCard
        side="left"
        doc={left}
        editing={editing}
        onOpen={onOpen}
        onEdit={onEdit}
        onSave={onSave}
        onDropFiles={onDropFiles}
      />
      <button
        type="button"
        className="swap-btn"
        data-testid="swap"
        aria-label="交换左右两侧"
        title={canSwap ? `交换左右两侧 (${mod}⇧X)` : '两侧都有文件时可交换'}
        disabled={!canSwap}
        onClick={onSwap}
      >
        <ArrowLeftRight size={15} strokeWidth={1.9} />
      </button>
      <FileCard
        side="right"
        doc={right}
        editing={editing}
        onOpen={onOpen}
        onEdit={onEdit}
        onSave={onSave}
        onDropFiles={onDropFiles}
      />
    </div>
  );
}
