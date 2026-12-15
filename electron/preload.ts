/**
 * DiffCompare preload bridge.
 *
 * Runs sandboxed with context isolation enabled. The renderer never sees
 * ipcRenderer or Node APIs directly; everything goes through the typed
 * `window.diffAPI` surface defined in src/shared/contracts.ts.
 */

import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type {
  DiffAPI,
  ExportFileRequest,
  ExportFileResult,
  MenuCommand,
  OpenedFile,
  SaveFileRequest,
  SaveFileResult,
  Side,
  WindowState,
} from '../src/shared/contracts';
import { IPC, isMenuCommand, type IpcResult } from './ipc-channels';

const platform =
  typeof process !== 'undefined' && typeof process.platform === 'string' && process.platform
    ? process.platform
    : 'darwin';

/* -------------------------------------------------------------------------- */
/* Editable-focus tracking (internal, not exposed on DiffAPI)                 */
/* -------------------------------------------------------------------------- */
//
// Main handles native shortcuts in before-input-event and needs to know
// synchronously whether an editable field has focus, so Cmd+Z / Cmd+Shift+Z can
// drive native text undo and Alt+Up/Down can stay native. Preload shares the
// page DOM (isolated JS world), so it observes focus and reports changes over a
// dedicated channel.

let lastEditableFocus = false;
let focusListenersInstalled = false;

function isEditableElement(element: Element | null): boolean {
  if (!element) return false;
  try {
    if (element instanceof HTMLTextAreaElement) return !element.readOnly && !element.disabled;
    if (element instanceof HTMLInputElement) {
      const type = (element.type || 'text').toLowerCase();
      const textLike =
        type === 'text' ||
        type === 'search' ||
        type === 'url' ||
        type === 'tel' ||
        type === 'email' ||
        type === 'password' ||
        type === 'number';
      return textLike && !element.readOnly && !element.disabled;
    }
    if (element instanceof HTMLElement && element.isContentEditable) return true;
    return false;
  } catch {
    return false;
  }
}

function reportFocusState(): void {
  try {
    if (typeof document === 'undefined') return;
    const active = document.activeElement;
    const editable = Boolean(active && isEditableElement(active) && document.hasFocus());
    if (editable === lastEditableFocus) return;
    lastEditableFocus = editable;
    ipcRenderer.send(IPC.focusState, { editable });
  } catch {
    /* focus tracking is best effort */
  }
}

function installFocusTracking(): void {
  if (focusListenersInstalled || typeof window === 'undefined') return;
  focusListenersInstalled = true;
  try {
    window.addEventListener('focusin', reportFocusState, true);
    window.addEventListener('focusout', reportFocusState, true);
    window.addEventListener('focus', reportFocusState, true);
    window.addEventListener('blur', reportFocusState, true);
    document.addEventListener('selectionchange', reportFocusState, true);
    document.addEventListener('DOMContentLoaded', reportFocusState, { once: true, capture: true });
    window.addEventListener('load', reportFocusState, { once: true, capture: true });
  } catch {
    /* ignore */
  }
  reportFocusState();
}

installFocusTracking();

function toFriendlyError(error: unknown, fallback: string): Error {
  if (error instanceof Error && error.message && !/Error invoking remote method/i.test(error.message)) {
    return error;
  }
  return new Error(fallback);
}

/** Unwrap the main-process envelope into a value or a clean Error. */
async function invoke<T>(channel: string, payload?: unknown, fallbackMessage = '操作失败，请稍后重试。'): Promise<T> {
  let result: IpcResult<T>;
  try {
    result = (await ipcRenderer.invoke(channel, payload)) as IpcResult<T>;
  } catch (error) {
    throw toFriendlyError(error, fallbackMessage);
  }
  if (!result || typeof result !== 'object') {
    throw new Error(fallbackMessage);
  }
  if (result.ok === false) {
    const message = result.error?.message || fallbackMessage;
    const error = new Error(message) as Error & { code?: string };
    if (result.error?.code) error.code = result.error.code;
    throw error;
  }
  return result.data;
}

function normalizeSide(side: unknown): Side {
  return side === 'right' ? 'right' : 'left';
}

const api: DiffAPI = {
  isElectron: true,
  platform,

  openFileDialog(side: Side): Promise<OpenedFile | null> {
    return invoke<OpenedFile | null>(IPC.openDialog, { side: normalizeSide(side) }, '打开文件失败，请重试。');
  },

  readFileByPath(path: string): Promise<OpenedFile> {
    return invoke<OpenedFile>(IPC.readFile, { path: String(path ?? '') }, '读取文件失败，请重试。');
  },

  saveFile(request: SaveFileRequest): Promise<SaveFileResult> {
    const payload: SaveFileRequest = {
      path: typeof request?.path === 'string' && request.path ? request.path : null,
      text: typeof request?.text === 'string' ? request.text : '',
      eol: request?.eol === '\r\n' || request?.eol === '\r' ? request.eol : '\n',
      encodingId: typeof request?.encodingId === 'string' ? request.encodingId : 'utf8',
      bom: Boolean(request?.bom),
      suggestedName: typeof request?.suggestedName === 'string' ? request.suggestedName : undefined,
      saveAs: Boolean(request?.saveAs),
    };
    return invoke<SaveFileResult>(IPC.saveFile, payload, '保存文件失败，请重试。');
  },

  exportFile(request: ExportFileRequest): Promise<ExportFileResult | null> {
    const payload: ExportFileRequest = {
      suggestedName: typeof request?.suggestedName === 'string' ? request.suggestedName : 'export.txt',
      content: typeof request?.content === 'string' ? request.content : '',
      filterName: typeof request?.filterName === 'string' ? request.filterName : '导出文件',
      extensions: Array.isArray(request?.extensions)
        ? request.extensions.filter((ext): ext is string => typeof ext === 'string' && ext.length > 0)
        : [],
    };
    return invoke<ExportFileResult>(IPC.exportFile, payload, '导出文件失败，请重试。');
  },

  async revealInFinder(path: string): Promise<void> {
    await invoke<null>(IPC.revealInFinder, { path: String(path ?? '') }, '无法在访达中显示该文件。');
  },

  getPathForFile(file: File): string | null {
    try {
      if (!file || typeof webUtils?.getPathForFile !== 'function') return null;
      const filePath = webUtils.getPathForFile(file);
      return typeof filePath === 'string' && filePath.length > 0 ? filePath : null;
    } catch {
      return null;
    }
  },

  onMenuCommand(listener: (command: MenuCommand) => void): () => void {
    if (typeof listener !== 'function') return () => {};
    const handler = (_event: unknown, command: unknown): void => {
      if (!isMenuCommand(command)) return;
      try {
        listener(command);
      } catch (error) {
        console.error('[diffAPI] onMenuCommand listener failed:', error);
      }
    };
    ipcRenderer.on(IPC.menuCommand, handler);
    return () => {
      ipcRenderer.removeListener(IPC.menuCommand, handler);
    };
  },

  onOpenFiles(listener: (paths: string[]) => void): () => void {
    if (typeof listener !== 'function') return () => {};
    const handler = (_event: unknown, paths: unknown): void => {
      if (!Array.isArray(paths)) return;
      const list = paths.filter((item): item is string => typeof item === 'string' && item.length > 0);
      if (list.length === 0) return;
      try {
        listener(list);
      } catch (error) {
        console.error('[diffAPI] onOpenFiles listener failed:', error);
      }
    };
    ipcRenderer.on(IPC.openFiles, handler);
    return () => {
      ipcRenderer.removeListener(IPC.openFiles, handler);
    };
  },

  windowControls: {
    minimize(): void {
      ipcRenderer.send(IPC.windowMinimize);
    },
    toggleMaximize(): void {
      ipcRenderer.send(IPC.windowToggleMaximize);
    },
    toggleFullscreen(): void {
      ipcRenderer.send(IPC.windowToggleFullscreen);
    },
    close(): void {
      ipcRenderer.send(IPC.windowClose);
    },
    getState(): Promise<WindowState> {
      return invoke<WindowState>(IPC.windowGetState, undefined, '无法读取窗口状态。');
    },
    onStateChange(listener: (state: WindowState) => void): () => void {
      if (typeof listener !== 'function') return () => {};
      const handler = (_event: unknown, state: unknown): void => {
        if (!state || typeof state !== 'object') return;
        const raw = state as Partial<WindowState>;
        try {
          listener({
            fullscreen: Boolean(raw.fullscreen),
            maximized: Boolean(raw.maximized),
            focused: Boolean(raw.focused),
          });
        } catch (error) {
          console.error('[diffAPI] window state listener failed:', error);
        }
      };
      ipcRenderer.on(IPC.windowState, handler);
      return () => {
        ipcRenderer.removeListener(IPC.windowState, handler);
      };
    },
  },

  ready(): void {
    ipcRenderer.send(IPC.ready);
  },
};

contextBridge.exposeInMainWorld('diffAPI', Object.freeze(api));
