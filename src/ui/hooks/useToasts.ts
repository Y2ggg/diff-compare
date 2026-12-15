import { useCallback, useEffect, useRef, useState } from 'react';
import type { ToastItem, ToastKind } from '../types';

const MAX_TOASTS = 4;
const NORMAL_DURATION = 3500;
const ERROR_DURATION = 5000;
const LEAVE_DURATION = 180;

export function useToasts() {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const toastsRef = useRef<ToastItem[]>(toasts);
  toastsRef.current = toasts;
  const idRef = useRef(0);
  const timersRef = useRef<Map<number, number[]>>(new Map());

  const clearTimers = useCallback((id: number) => {
    const timers = timersRef.current.get(id);
    if (!timers) return;
    for (const timer of timers) window.clearTimeout(timer);
    timersRef.current.delete(id);
  }, []);

  const dismiss = useCallback(
    (id: number) => {
      clearTimers(id);
      setToasts((prev) => prev.filter((toast) => toast.id !== id));
    },
    [clearTimers],
  );

  const push = useCallback(
    (message: string, type: ToastKind = 'info', duration?: number): number => {
      const total = duration ?? (type === 'error' ? ERROR_DURATION : NORMAL_DURATION);
      // Repeating the same message (e.g. two quick merges) refreshes the
      // existing toast instead of stacking duplicates.
      const duplicate = toastsRef.current.find(
        (toast) => toast.message === message && toast.type === type && !toast.leaving,
      );
      let id: number;
      if (duplicate) {
        id = duplicate.id;
        clearTimers(id);
        setToasts((prev) =>
          prev.map((toast) =>
            toast.id === id ? { ...toast, leaving: false, duration: total } : toast,
          ),
        );
      } else {
        id = idRef.current + 1;
        idRef.current = id;
        const item: ToastItem = { id, type, message, duration: total, leaving: false };
        setToasts((prev) => {
          const next = [...prev, item];
          if (next.length > MAX_TOASTS) {
            const dropped = next.slice(0, next.length - MAX_TOASTS);
            for (const d of dropped) clearTimers(d.id);
            return next.slice(-MAX_TOASTS);
          }
          return next;
        });
      }
      const timers: number[] = [];
      timers.push(
        window.setTimeout(() => {
          setToasts((prev) =>
            prev.map((toast) => (toast.id === id ? { ...toast, leaving: true } : toast)),
          );
        }, Math.max(0, total - LEAVE_DURATION)),
      );
      timers.push(
        window.setTimeout(() => {
          timersRef.current.delete(id);
          setToasts((prev) => prev.filter((toast) => toast.id !== id));
        }, total),
      );
      timersRef.current.set(id, timers);
      return id;
    },
    [clearTimers],
  );

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      for (const list of timers.values()) {
        for (const timer of list) window.clearTimeout(timer);
      }
      timers.clear();
    };
  }, []);

  return { toasts, pushToast: push, dismissToast: dismiss };
}
