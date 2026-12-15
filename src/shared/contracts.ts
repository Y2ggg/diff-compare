/**
 * Shared contracts between the renderer, the preload bridge and Electron main.
 * This file is the single source of truth for IPC payloads and menu commands.
 */

export type Eol = '\n' | '\r\n' | '\r';

export type Side = 'left' | 'right';

/** Options that change how two texts are compared. */
export interface DiffOptions {
  /** Treat "Hello" and "hello" as equal. */
  ignoreCase: boolean;
  /** Ignore leading/trailing whitespace and collapse inner whitespace runs. */
  ignoreWhitespace: boolean;
}

/** A text file opened by Electron main or the browser fallback. */
export interface OpenedFile {
  /** Absolute path in Electron; null in the browser fallback / pasted text. */
  path: string | null;
  name: string;
  /**
   * File content normalized to LF line endings. Trailing newline, if present,
   * is preserved (`"a\n"` stays `"a\n"`).
   */
  text: string;
  /** Dominant original line ending, used when writing the file back. */
  eol: Eol;
  /** Human readable encoding name, e.g. "UTF-8" or "GB18030". */
  encoding: string;
  /** iconv-lite encoding id, e.g. "utf8" or "gb18030". */
  encodingId: string;
  /** Whether the original file started with a BOM. */
  bom: boolean;
  /** Original byte size. */
  size: number;
  /** Last modified time in epoch milliseconds. */
  modifiedAt: number;
}

export interface ReadFileError {
  code: 'TOO_LARGE' | 'BINARY' | 'NOT_FOUND' | 'PERMISSION' | 'UNKNOWN';
  message: string;
}

export interface SaveFileRequest {
  /** Existing absolute path, or null when the document has never been saved. */
  path: string | null;
  /** Normalized LF text, including a trailing newline when present. */
  text: string;
  /** Target line ending used when writing bytes. */
  eol: Eol;
  encodingId: string;
  bom: boolean;
  suggestedName?: string;
  /** Force the native save dialog even when `path` is present. */
  saveAs?: boolean;
}

export interface SaveFileResult {
  canceled?: boolean;
  path?: string;
  name?: string;
  size?: number;
  modifiedAt?: number;
  encoding?: string;
  encodingId?: string;
  bom?: boolean;
  eol?: Eol;
}

export interface ExportFileRequest {
  suggestedName: string;
  content: string;
  filterName: string;
  extensions: string[];
}

export interface ExportFileResult {
  canceled?: boolean;
  path?: string;
}

/** Commands sent from the native application menu to the renderer. */
export type MenuCommand =
  | 'open-left'
  | 'open-right'
  | 'edit-left'
  | 'edit-right'
  | 'save'
  | 'save-as-left'
  | 'save-as-right'
  | 'find'
  | 'next-diff'
  | 'prev-diff'
  | 'copy-to-right'
  | 'copy-to-left'
  | 'swap'
  | 'toggle-diff-only'
  | 'toggle-wrap'
  | 'toggle-ignore-case'
  | 'toggle-ignore-whitespace'
  | 'toggle-sidebar'
  | 'toggle-theme'
  | 'zoom-in'
  | 'zoom-out'
  | 'zoom-reset'
  | 'export-html'
  | 'export-patch'
  | 'new-compare'
  | 'undo'
  | 'redo'
  | 'shortcuts';

/** State of the custom window chrome. */
export interface WindowState {
  fullscreen: boolean;
  maximized: boolean;
  focused: boolean;
}

/** Custom window buttons drawn in the app title bar (frameless window). */
export interface WindowControls {
  minimize(): void;
  /** Maximize / restore (zoom) the window. */
  toggleMaximize(): void;
  /** Enter / leave macOS fullscreen. */
  toggleFullscreen(): void;
  close(): void;
  getState(): Promise<WindowState>;
  onStateChange(listener: (state: WindowState) => void): () => void;
}

/** Bridge exposed by the Electron preload script as `window.diffAPI`. */
export interface DiffAPI {
  isElectron: true;
  /** process.platform, e.g. "darwin". */
  platform: string;
  openFileDialog(side: Side): Promise<OpenedFile | null>;
  readFileByPath(path: string): Promise<OpenedFile>;
  saveFile(request: SaveFileRequest): Promise<SaveFileResult>;
  exportFile(request: ExportFileRequest): Promise<ExportFileResult | null>;
  revealInFinder(path: string): Promise<void>;
  getPathForFile(file: File): string | null;
  onMenuCommand(listener: (command: MenuCommand) => void): () => void;
  onOpenFiles(listener: (paths: string[]) => void): () => void;
  windowControls: WindowControls;
  ready(): void;
}

/** Maximum accepted file size (bytes) for text comparison. */
export const MAX_FILE_SIZE = 10 * 1024 * 1024;

export const APP_NAME = 'DiffCompare';
export const APP_TAGLINE = '专注文本对比';

/** Relative time helper shared by UI and docs is intentionally kept in UI. */
export const APP_VERSION = '1.1.0';
