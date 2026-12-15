/**
 * IPC channel names and payload envelopes shared by the Electron main process
 * and the preload bridge. Kept free of Electron / Node imports so it can be
 * bundled into the sandboxed preload script.
 */

import type { MenuCommand } from '../src/shared/contracts';

export const IPC = {
  /** Renderer -> main: open the native file picker for one side. */
  openDialog: 'app:open-dialog',
  /** Renderer -> main: read a file by absolute path and decode it. */
  readFile: 'app:read-file',
  /** Renderer -> main: save text with its original encoding / BOM / EOL. */
  saveFile: 'app:save-file',
  /** Renderer -> main: export a report/patch through a native save dialog. */
  exportFile: 'app:export-file',
  /** Renderer -> main: reveal a file in Finder / file manager. */
  revealInFinder: 'app:reveal-in-finder',
  /** Renderer -> main: the UI mounted and is ready to receive events. */
  ready: 'app:ready',
  /**
   * Preload -> main: internal focus report so shortcuts that must preserve
   * native text editing (Cmd+Z / Alt+Up/Down) can tell whether an editable
   * field is focused. Not part of the public DiffAPI.
   */
  focusState: 'app:focus-state',
  /** Main -> renderer: a native menu item was triggered. */
  menuCommand: 'menu:command',
  /** Main -> renderer: files requested via CLI, open-file or 2nd instance. */
  openFiles: 'app:open-files',
  /** Renderer -> main: custom window chrome controls. */
  windowMinimize: 'window:minimize',
  windowToggleMaximize: 'window:toggle-maximize',
  windowToggleFullscreen: 'window:toggle-fullscreen',
  windowClose: 'window:close',
  windowGetState: 'window:get-state',
  /** Main -> renderer: fullscreen / maximized / focus changes. */
  windowState: 'window:state',
} as const;

/** Error shape sent back to the preload bridge (which rethrows a clean Error). */
export interface IpcErrorPayload {
  code: string;
  message: string;
}

/** Envelope used by all invoke handlers so renderer errors stay friendly. */
export type IpcResult<T> = { ok: true; data: T } | { ok: false; error: IpcErrorPayload };

/**
 * Runtime whitelist of menu commands (mirrors MenuCommand in contracts.ts).
 * Used by the preload bridge to validate IPC payloads.
 */
export const MENU_COMMANDS = [
  'open-left',
  'open-right',
  'edit-left',
  'edit-right',
  'save',
  'save-as-left',
  'save-as-right',
  'find',
  'next-diff',
  'prev-diff',
  'copy-to-right',
  'copy-to-left',
  'swap',
  'toggle-diff-only',
  'toggle-wrap',
  'toggle-ignore-case',
  'toggle-ignore-whitespace',
  'toggle-sidebar',
  'toggle-theme',
  'zoom-in',
  'zoom-out',
  'zoom-reset',
  'export-html',
  'export-patch',
  'new-compare',
  'undo',
  'redo',
  'shortcuts',
] as const satisfies readonly MenuCommand[];

const MENU_COMMAND_SET = new Set<string>(MENU_COMMANDS);

export function isMenuCommand(value: unknown): value is MenuCommand {
  return typeof value === 'string' && MENU_COMMAND_SET.has(value);
}
