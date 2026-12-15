import { useCallback, useEffect, useState } from 'react';

const STORAGE_KEY = 'diffcompare.zoom';
export const ZOOM_STEPS = [80, 90, 100, 110, 120, 130, 140, 150] as const;
const BASE_CODE_SIZE = 13;
const BASE_LINE_HEIGHT = 24;

function initialZoom(): number {
  try {
    const stored = Number(localStorage.getItem(STORAGE_KEY));
    if ((ZOOM_STEPS as readonly number[]).includes(stored)) return stored;
  } catch {
    /* ignore */
  }
  return 100;
}

export function useZoom() {
  const [zoom, setZoom] = useState<number>(initialZoom);

  useEffect(() => {
    const root = document.documentElement;
    const code = (BASE_CODE_SIZE * zoom) / 100;
    const line = Math.max(16, Math.round((BASE_LINE_HEIGHT * zoom) / 100));
    root.style.setProperty('--code-size', `${code.toFixed(2)}px`);
    root.style.setProperty('--code-line', `${line}px`);
    try {
      localStorage.setItem(STORAGE_KEY, String(zoom));
    } catch {
      /* ignore */
    }
  }, [zoom]);

  const zoomIn = useCallback(() => {
    setZoom((z) => (ZOOM_STEPS as readonly number[]).find((step) => step > z) ?? z);
  }, []);
  const zoomOut = useCallback(() => {
    setZoom((z) => [...ZOOM_STEPS].reverse().find((step) => step < z) ?? z);
  }, []);
  const zoomReset = useCallback(() => setZoom(100), []);

  return { zoom, zoomIn, zoomOut, zoomReset };
}
