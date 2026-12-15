import { useCallback, useState } from 'react';
import { isElectron } from '../../platform';
import type { DocState, RecentEntry } from '../types';

const STORAGE_KEY = 'diffcompare.recent.v1';
const MAX_RECENT = 5;

function isValidEntry(value: unknown): value is RecentEntry {
  if (!value || typeof value !== 'object') return false;
  const entry = value as Record<string, unknown>;
  return (
    typeof entry.id === 'string' &&
    typeof entry.leftPath === 'string' &&
    typeof entry.rightPath === 'string' &&
    typeof entry.leftName === 'string' &&
    typeof entry.rightName === 'string' &&
    typeof entry.openedAt === 'number'
  );
}

function loadRecent(): RecentEntry[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isValidEntry).slice(0, MAX_RECENT);
  } catch {
    return [];
  }
}

function persist(entries: RecentEntry[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
  } catch {
    /* storage may be unavailable */
  }
}

export function useRecent() {
  const [recent, setRecent] = useState<RecentEntry[]>(loadRecent);

  const record = useCallback((left: DocState, right: DocState) => {
    if (!isElectron || !left.path || !right.path) return;
    const entry: RecentEntry = {
      id: `${left.path}\u0000${right.path}`,
      leftPath: left.path,
      rightPath: right.path,
      leftName: left.name,
      rightName: right.name,
      openedAt: Date.now(),
    };
    setRecent((prev) => {
      const next = [entry, ...prev.filter((item) => item.id !== entry.id)].slice(0, MAX_RECENT);
      persist(next);
      return next;
    });
  }, []);

  const remove = useCallback((id: string) => {
    setRecent((prev) => {
      const next = prev.filter((item) => item.id !== id);
      persist(next);
      return next;
    });
  }, []);

  const clear = useCallback(() => {
    setRecent([]);
    persist([]);
  }, []);

  return { recent, record, remove, clear };
}
