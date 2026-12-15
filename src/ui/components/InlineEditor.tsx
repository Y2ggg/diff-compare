import { useEffect, useMemo, useRef } from 'react';
import { Check, Pencil, X } from 'lucide-react';
import { isMac, modKeyLabel } from '../../platform';
import type { DocState, EditingState, Side } from '../types';
import { cx, sideLabel } from '../utils/format';

interface InlineEditorProps {
  editing: EditingState;
  left: DocState | null;
  right: DocState | null;
  onChange: (side: Side, value: string) => void;
  onApply: () => void;
  onCancel: () => void;
}

const SIDES: readonly Side[] = ['left', 'right'];

/**
 * Direct in-place editor for the comparison workspace.
 *
 * Replaces the old modal editor / paste dialog: both panes become plain
 * textareas side by side, so text can be updated right where it is compared.
 * `⌘Enter` applies and re-diffs; `Esc` cancels.
 */
export function InlineEditor({ editing, left, right, onChange, onApply, onCancel }: InlineEditorProps) {
  const mod = modKeyLabel();
  const enterKey = isMac ? '↵' : 'Enter';
  const docs: Record<Side, DocState | null> = { left, right };
  const drafts: Record<Side, string> = { left: editing.leftDraft, right: editing.rightDraft };
  const leftRef = useRef<HTMLTextAreaElement>(null);
  const rightRef = useRef<HTMLTextAreaElement>(null);
  const leftGutterRef = useRef<HTMLDivElement>(null);
  const rightGutterRef = useRef<HTMLDivElement>(null);
  const textareaRefs = { left: leftRef, right: rightRef };
  const gutterRefs = { left: leftGutterRef, right: rightGutterRef };

  useEffect(() => {
    const target = textareaRefs[editing.focusSide].current;
    if (!target) return;
    target.focus();
    const end = target.value.length;
    try {
      target.setSelectionRange(end, end);
    } catch {
      /* ignore */
    }
    // Only auto-focus when the editor opens, not on every keystroke.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const lineNumbers = useMemo(
    () => ({
      left: Array.from({ length: Math.max(1, editing.leftDraft.split('\n').length) }, (_, i) => i + 1).join('\n'),
      right: Array.from({ length: Math.max(1, editing.rightDraft.split('\n').length) }, (_, i) => i + 1).join('\n'),
    }),
    [editing.leftDraft, editing.rightDraft],
  );

  const bothEmpty = editing.source === 'paste' && editing.leftDraft === '' && editing.rightDraft === '';
  const applyLabel = editing.source === 'paste' ? '开始对比' : '重新对比';

  return (
    <div className="inline-editor-wrap" data-testid="inline-editor">
      <div className="edit-bar" data-testid="edit-bar">
        <div className="edit-bar-copy">
          <span className="edit-bar-title">
            <Pencil size={14} strokeWidth={1.9} />
            {editing.source === 'paste' ? '粘贴文本' : '编辑文本'}
          </span>
          <span className="edit-bar-hint">
            {editing.source === 'paste'
              ? '在左右两侧粘贴或输入文本，完成后开始对比'
              : '两侧内容均可直接修改；完成后重新对比，保存时保留原编码与换行'}
          </span>
        </div>
        <div className="edit-bar-actions">
          <button
            type="button"
            className="btn btn--outline"
            data-testid="inline-edit-cancel"
            title="取消编辑 (Esc)"
            onClick={onCancel}
          >
            <X size={14} strokeWidth={2} />
            取消
            <kbd className="kbd kbd--tiny">Esc</kbd>
          </button>
          <button
            type="button"
            className="btn btn--primary"
            data-testid="inline-edit-apply"
            title={`${applyLabel} (${mod}${enterKey})`}
            disabled={bothEmpty}
            onClick={onApply}
          >
            <Check size={15} strokeWidth={2.2} />
            {applyLabel}
            <kbd className="kbd kbd--tiny kbd--on-primary">
              {mod}
              {enterKey}
            </kbd>
          </button>
        </div>
      </div>

      <div className="inline-panes">
        {SIDES.map((side) => {
          const doc = docs[side];
          const disabled = !doc;
          const sideText = sideLabel(side);
          return (
            <section
              key={side}
              className={cx('inline-pane', `inline-pane--${side}`, disabled && 'is-disabled')}
              data-side={side}
              aria-label={`${sideText}文本编辑区`}
            >
              <div className="inline-pane-head">
                <span className="inline-pane-side">{sideText}</span>
                <span className="inline-pane-name" title={doc?.path ?? doc?.name}>
                  {doc ? doc.name : '尚未选择文件'}
                </span>
                <span className="inline-pane-state">{disabled ? '不可编辑' : '可编辑'}</span>
              </div>
              <div className="inline-pane-body">
                <div
                  className="inline-gutter"
                  ref={gutterRefs[side]}
                  aria-hidden="true"
                  data-testid={`inline-gutter-${side}`}
                >
                  {lineNumbers[side]}
                </div>
                <textarea
                  ref={textareaRefs[side]}
                  className="inline-textarea"
                  data-testid={`inline-editor-${side}`}
                  aria-label={`编辑${sideText}文本`}
                  value={drafts[side]}
                  onChange={(event) => onChange(side, event.target.value)}
                  onScroll={(event) => {
                    const gutter = gutterRefs[side].current;
                    if (gutter) gutter.scrollTop = event.currentTarget.scrollTop;
                  }}
                  wrap="off"
                  spellCheck={false}
                  autoCapitalize="off"
                  autoCorrect="off"
                  autoComplete="off"
                  disabled={disabled}
                  placeholder={
                    disabled
                      ? '请先选择这一侧的文件'
                      : editing.source === 'paste'
                        ? `在此粘贴或输入${sideText}文本…`
                        : `输入${sideText}文本…`
                  }
                />
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
