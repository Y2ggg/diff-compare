import { useState, type DragEvent } from 'react';
import {
  Clock,
  ClipboardPaste,
  FileText,
  FolderOpen,
  History,
  UploadCloud,
  X,
} from 'lucide-react';
import brandMark from '../../assets/brand-mark.svg';
import type { RecentEntry } from '../types';
import { formatAbsoluteTime, formatRelativeTime } from '../utils/format';

interface WelcomeProps {
  recent: RecentEntry[];
  showRecent: boolean;
  onChooseFiles: () => void;
  onPasteCompare: () => void;
  onOpenRecent: (entry: RecentEntry) => void;
  onClearRecent: () => void;
  onDropFiles: (files: File[]) => void;
}

export function Welcome({
  recent,
  showRecent,
  onChooseFiles,
  onPasteCompare,
  onOpenRecent,
  onClearRecent,
  onDropFiles,
}: WelcomeProps) {
  const [dragging, setDragging] = useState(false);

  const handleDragOver = (event: DragEvent<HTMLButtonElement>) => {
    event.preventDefault();
    event.stopPropagation();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
    if (!dragging) setDragging(true);
  };
  const handleDragLeave = (event: DragEvent<HTMLButtonElement>) => {
    const next = event.relatedTarget as Node | null;
    if (next && event.currentTarget.contains(next)) return;
    setDragging(false);
  };
  const handleDrop = (event: DragEvent<HTMLButtonElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setDragging(false);
    const files = Array.from(event.dataTransfer.files || []);
    if (files.length) onDropFiles(files);
  };

  return (
    <div className="welcome" data-testid="welcome">
      <div className="welcome-ambient" aria-hidden="true" />
      <div className="welcome-inner">
        <section className="welcome-hero" aria-labelledby="welcome-title">
          <img className="welcome-mark" src={brandMark} alt="" width={44} height={44} draggable={false} />
          <h1 className="welcome-title" id="welcome-title">
            让每一处差异，清晰可见。
          </h1>
          <p className="welcome-sub">
            打开两份文本，逐行对比；也可以直接在对比区修改内容。
          </p>

          <div className="welcome-actions">
            <button
              type="button"
              className="btn btn--primary btn--lg"
              data-testid="choose-files"
              onClick={onChooseFiles}
            >
              <FolderOpen size={17} strokeWidth={1.9} />
              选择两份文件
            </button>
            <button
              type="button"
              className="btn btn--outline btn--lg"
              data-testid="paste-compare"
              onClick={onPasteCompare}
            >
              <ClipboardPaste size={16} strokeWidth={1.9} />
              粘贴文本
            </button>
          </div>

          <button
            type="button"
            className={`welcome-dropzone${dragging ? ' is-dragover' : ''}`}
            data-testid="welcome-dropzone"
            onClick={onChooseFiles}
            onDragOver={handleDragOver}
            onDragEnter={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
          >
            <span className="welcome-dropzone-icon" aria-hidden="true">
              <UploadCloud size={19} strokeWidth={1.8} />
            </span>
            <span className="welcome-dropzone-copy">
              <span className="welcome-dropzone-title">或将两份文件拖到这里</span>
              <span className="welcome-dropzone-sub">按顺序作为左侧 / 右侧；只拖入一份也可以先打开一侧</span>
            </span>
          </button>
        </section>

        {showRecent && recent.length > 0 ? (
          <section className="welcome-recent" aria-label="最近对比">
            <div className="welcome-recent-head">
              <h2 className="welcome-recent-title">
                <History size={13} strokeWidth={1.9} />
                最近对比
              </h2>
              <button
                type="button"
                className="welcome-recent-clear"
                data-testid="clear-recent"
                title="清空最近对比记录"
                onClick={onClearRecent}
              >
                <X size={12} strokeWidth={2} />
                清空
              </button>
            </div>
            <div className="welcome-recent-list">
              {recent.map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  className="recent-item"
                  data-testid="recent-item"
                  title={`${entry.leftPath}\n${entry.rightPath}`}
                  onClick={() => onOpenRecent(entry)}
                >
                  <span className="recent-icon" aria-hidden="true">
                    <FileText size={14} strokeWidth={1.8} />
                  </span>
                  <span className="recent-names">
                    <span className="recent-name">{entry.leftName}</span>
                    <span className="recent-arrow" aria-hidden="true">
                      ↔
                    </span>
                    <span className="recent-name">{entry.rightName}</span>
                  </span>
                  <span className="recent-time" title={formatAbsoluteTime(entry.openedAt)}>
                    <Clock size={11} strokeWidth={1.8} />
                    {formatRelativeTime(entry.openedAt)}
                  </span>
                </button>
              ))}
            </div>
          </section>
        ) : null}

        <p className="welcome-foot">本地处理 · 文件不会离开你的设备</p>
      </div>
    </div>
  );
}
