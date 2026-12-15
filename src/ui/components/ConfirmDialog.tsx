import { useRef } from 'react';
import { AlertTriangle } from 'lucide-react';
import { Modal } from './Modal';
import { cx, sideLabel } from '../utils/format';

interface ConfirmDialogProps {
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel: string;
  tone: 'danger' | 'default';
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  title,
  message,
  confirmLabel,
  cancelLabel,
  tone,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const cancelRef = useRef<HTMLButtonElement>(null);

  return (
    <Modal
      onClose={onCancel}
      labelledBy="confirm-title"
      className="modal-confirm"
      testId="confirm-dialog"
      initialFocusRef={cancelRef}
      width={412}
    >
      <div className="confirm-body">
        <span className={cx('confirm-icon', tone === 'danger' && 'is-danger')} aria-hidden="true">
          <AlertTriangle size={20} strokeWidth={1.9} />
        </span>
        <div className="confirm-copy">
          <h2 className="modal-title" id="confirm-title">
            {title}
          </h2>
          <p className="confirm-message">{message}</p>
        </div>
      </div>
      <div className="modal-footer">
        <button
          type="button"
          ref={cancelRef}
          className="btn btn--ghost"
          data-testid="confirm-cancel"
          onClick={onCancel}
        >
          {cancelLabel}
        </button>
        <button
          type="button"
          className={cx('btn', tone === 'danger' ? 'btn--danger' : 'btn--primary')}
          data-testid="confirm-continue"
          onClick={onConfirm}
        >
          {confirmLabel}
        </button>
      </div>
    </Modal>
  );
}

/** Build the standard "unsaved changes" message for a set of sides. */
export function unsavedMessage(names: Array<{ side: 'left' | 'right'; name: string }>): string {
  const list = names.map((item) => `${sideLabel(item.side)}「${item.name}」`).join('、');
  return `${list}有尚未保存的修改。继续操作将丢失这些修改，是否继续？`;
}
