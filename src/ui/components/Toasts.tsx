import { AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';
import type { ToastItem } from '../types';
import { cx } from '../utils/format';

interface ToastsProps {
  toasts: ToastItem[];
  onDismiss: (id: number) => void;
}

const ICONS = {
  success: CheckCircle2,
  error: AlertTriangle,
  info: Info,
} as const;

export function Toasts({ toasts, onDismiss }: ToastsProps) {
  if (toasts.length === 0) return null;
  return (
    <div className="toast-stack" aria-live="polite" aria-atomic="false">
      {toasts.map((toast) => {
        const Icon = ICONS[toast.type];
        return (
          <div
            key={toast.id}
            className={cx('toast', `toast--${toast.type}`, toast.leaving && 'is-leaving')}
            data-testid="toast"
            data-toast-type={toast.type}
            role="status"
          >
            <span className="toast-icon" aria-hidden="true">
              <Icon size={15} strokeWidth={2} />
            </span>
            <span className="toast-message">{toast.message}</span>
            <button
              type="button"
              className="toast-close"
              aria-label="关闭通知"
              title="关闭"
              onClick={() => onDismiss(toast.id)}
            >
              <X size={12} strokeWidth={2} />
            </button>
          </div>
        );
      })}
    </div>
  );
}
