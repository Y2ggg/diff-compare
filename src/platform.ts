/**
 * Platform facade used by the UI.
 *
 * In Electron every call is forwarded through the preload bridge. When the
 * renderer is served in a normal browser (for development and preview), a
 * FileReader / Blob fallback keeps the whole experience functional.
 */

import type {
  Eol,
  ExportFileRequest,
  ExportFileResult,
  MenuCommand,
  OpenedFile,
  SaveFileRequest,
  SaveFileResult,
  Side,
  WindowState,
} from './shared/contracts';

const bridge = typeof window !== 'undefined' ? window.diffAPI : undefined;

export const isElectron = Boolean(bridge?.isElectron);
export const platformName = bridge?.platform ?? 'web';
export const isMac = platformName === 'darwin';

const EMPTY_WINDOW_STATE: WindowState = { fullscreen: false, maximized: false, focused: true };

export function minimizeWindow(): void {
  bridge?.windowControls?.minimize();
}

export function toggleWindowMaximize(): void {
  bridge?.windowControls?.toggleMaximize();
}

export function toggleWindowFullscreen(): void {
  bridge?.windowControls?.toggleFullscreen();
}

export function closeWindow(): void {
  bridge?.windowControls?.close();
}

export async function getWindowState(): Promise<WindowState> {
  if (!bridge?.windowControls) return EMPTY_WINDOW_STATE;
  try {
    return await bridge.windowControls.getState();
  } catch {
    return EMPTY_WINDOW_STATE;
  }
}

export function subscribeWindowState(listener: (state: WindowState) => void): () => void {
  if (!bridge?.windowControls) return () => {};
  return bridge.windowControls.onStateChange(listener);
}

export function modKeyLabel(): string {
  return isMac ? '⌘' : 'Ctrl';
}

export function altKeyLabel(): string {
  return isMac ? '⌥' : 'Alt';
}

/* -------------------------------------------------------------------------- */
/* Browser helpers                                                            */
/* -------------------------------------------------------------------------- */

export function detectEolFromText(raw: string): { eol: Eol; mixed: boolean } {
  let crlf = 0;
  let lf = 0;
  let cr = 0;
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw.charCodeAt(i);
    if (ch === 13) {
      if (raw.charCodeAt(i + 1) === 10) {
        crlf += 1;
        i += 1;
      } else {
        cr += 1;
      }
    } else if (ch === 10) {
      lf += 1;
    }
  }
  const kinds = [crlf > 0, lf > 0, cr > 0].filter(Boolean).length;
  if (crlf >= lf && crlf >= cr) return { eol: crlf > 0 ? '\r\n' : '\n', mixed: kinds > 1 };
  if (cr >= lf) return { eol: '\r', mixed: kinds > 1 };
  return { eol: '\n', mixed: kinds > 1 };
}

export function normalizeToLf(raw: string): string {
  return raw.replace(/\r\n?/g, '\n');
}

function decodeBrowserBuffer(buffer: ArrayBuffer, name: string): OpenedFile {
  const bytes = new Uint8Array(buffer);
  let text: string;
  let encoding = 'UTF-8';
  let encodingId = 'utf8';
  let bom = false;

  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    bom = true;
    text = new TextDecoder('utf-8').decode(bytes.subarray(3));
  } else if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    bom = true;
    encoding = 'UTF-16 LE';
    encodingId = 'utf16le';
    text = new TextDecoder('utf-16le').decode(bytes.subarray(2));
  } else if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    bom = true;
    encoding = 'UTF-16 BE';
    encodingId = 'utf16be';
    text = new TextDecoder('utf-16be').decode(bytes.subarray(2));
  } else {
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
      encoding = 'GB18030';
      encodingId = 'gb18030';
      text = new TextDecoder('gb18030').decode(bytes);
    }
  }

  const { eol } = detectEolFromText(text);
  return {
    path: null,
    name,
    text: normalizeToLf(text),
    eol,
    encoding,
    encodingId,
    bom,
    size: buffer.byteLength,
    modifiedAt: Date.now(),
  };
}

function readBrowserFile(file: File): Promise<OpenedFile> {
  return file.arrayBuffer().then((buffer) => decodeBrowserBuffer(buffer, file.name));
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function pickBrowserFile(): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.style.display = 'none';
    document.body.appendChild(input);
    let settled = false;
    const finish = (file: File | null) => {
      if (settled) return;
      settled = true;
      input.remove();
      resolve(file);
    };
    input.addEventListener('change', () => finish(input.files?.[0] ?? null));
    input.addEventListener('cancel', () => finish(null));
    input.click();
  });
}

/* -------------------------------------------------------------------------- */
/* Public facade                                                              */
/* -------------------------------------------------------------------------- */

export async function openFileDialog(side: Side): Promise<OpenedFile | null> {
  if (bridge) return bridge.openFileDialog(side);
  const file = await pickBrowserFile();
  if (!file) return null;
  return readBrowserFile(file);
}

export async function readFileByPath(path: string): Promise<OpenedFile> {
  if (bridge) return bridge.readFileByPath(path);
  throw new Error('浏览器版本无法按路径读取文件，请使用文件选择或拖拽。');
}

export async function readDroppedFile(file: File): Promise<OpenedFile> {
  if (bridge) {
    const path = bridge.getPathForFile(file);
    if (path) return bridge.readFileByPath(path);
  }
  return readBrowserFile(file);
}

export async function saveFile(request: SaveFileRequest): Promise<SaveFileResult> {
  if (bridge) return bridge.saveFile(request);

  // Browser fallback: serialize as UTF-8 and trigger a download.
  const eol = request.eol === '\n' ? '\n' : request.eol === '\r\n' ? '\r\n' : '\r';
  let normalized = request.text;
  if (eol !== '\n') normalized = normalized.replace(/\n/g, eol);
  const name = request.suggestedName || request.path?.split(/[\\/]/).pop() || 'untitled.txt';
  const parts: BlobPart[] = [];
  if (request.bom) parts.push(new Uint8Array([0xef, 0xbb, 0xbf]));
  parts.push(normalized);
  const blob = new Blob(parts, { type: 'text/plain;charset=utf-8' });
  downloadBlob(blob, name);
  return {
    path: request.path ?? undefined,
    name,
    size: blob.size,
    modifiedAt: Date.now(),
    encoding: 'UTF-8',
    encodingId: 'utf8',
    bom: request.bom,
    eol: request.eol,
  };
}

export async function exportTextFile(request: ExportFileRequest): Promise<ExportFileResult | null> {
  if (bridge) return bridge.exportFile(request);
  const blob = new Blob([request.content], { type: 'text/plain;charset=utf-8' });
  downloadBlob(blob, request.suggestedName);
  return { path: undefined };
}

export async function revealInFinder(path: string): Promise<void> {
  if (bridge) return bridge.revealInFinder(path);
}

export function getFilePath(file: File): string | null {
  if (!bridge) return null;
  try {
    return bridge.getPathForFile(file) || null;
  } catch {
    return null;
  }
}

export function subscribeMenuCommands(listener: (command: MenuCommand) => void): () => void {
  if (!bridge) return () => {};
  return bridge.onMenuCommand(listener);
}

export function subscribeOpenFiles(listener: (paths: string[]) => void): () => void {
  if (!bridge) return () => {};
  return bridge.onOpenFiles(listener);
}

export function notifyRendererReady(): void {
  bridge?.ready();
}

export function joinPath(dir: string, name: string): string {
  if (!dir) return name;
  return dir.endsWith('/') ? `${dir}${name}` : `${dir}/${name}`;
}

export function basename(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).pop() ?? path;
}
