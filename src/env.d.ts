/// <reference types="vite/client" />

import type { DiffAPI } from './shared/contracts';

declare global {
  interface Window {
    diffAPI?: DiffAPI;
  }
}

export {};
