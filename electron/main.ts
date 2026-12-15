/**
 * DiffCompare Electron main process.
 *
 * Responsibilities:
 *  - single-instance window lifecycle (1440x900, hiddenInset title bar, dark /
 *    light native background following the system theme);
 *  - native Chinese application menu + shortcut commands;
 *  - file dialogs, reading/decoding text files, saving with original encoding /
 *    BOM / EOL, exporting reports, revealing files in Finder;
 *  - CLI file arguments, macOS `open-file`, and second-instance forwarding;
 *  - security hardening: context isolation, sandboxed preload, no node
 *    integration, navigation / window-open lockdown, denied permissions.
 */

import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  nativeTheme,
  screen,
  session,
  shell,
  type FileFilter,
  type IpcMainInvokeEvent,
  type OpenDialogOptions,
  type SaveDialogOptions,
  type WebContents,
} from 'electron';
import { existsSync, promises as fsp } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  APP_NAME,
  APP_VERSION,
  MAX_FILE_SIZE,
  type ExportFileResult,
  type MenuCommand,
  type OpenedFile,
  type ReadFileError,
  type SaveFileResult,
  type Side,
  type WindowState,
} from '../src/shared/contracts';
import {
  EncodingError,
  decodeBuffer,
  encodeText,
  encodingSupportsBom,
  formatByteSize,
  getEncodingName,
  resolveEncodingId,
  safeEol,
} from './encoding';
import { IPC, isMenuCommand, type IpcErrorPayload, type IpcResult } from './ipc-channels';
import { buildApplicationMenu, buildContextMenu } from './menu';
import { matchShortcut } from './shortcuts';

/* -------------------------------------------------------------------------- */
/* Constants                                                                  */
/* -------------------------------------------------------------------------- */

const isMac = process.platform === 'darwin';
const APP_TITLE = 'DiffCompare — 文本对比';
const DARK_BACKGROUND = '#0b0e13';
const LIGHT_BACKGROUND = '#f3f5f8';
const DEV_SERVER_URL = (process.env.VITE_DEV_SERVER_URL ?? '').trim();
const isDev = !app.isPackaged || Boolean(DEV_SERVER_URL);
const READY_FALLBACK_MS = 3000;
const DEFAULT_WINDOW_WIDTH = 1440;
const DEFAULT_WINDOW_HEIGHT = 900;
const MIN_WINDOW_WIDTH = 1080;
const MIN_WINDOW_HEIGHT = 700;
const SCREEN_MARGIN = 48;

/** Extensions offered in the "文本文件" filter of native dialogs. */
const TEXT_EXTENSIONS = [
  'txt', 'text', 'md', 'markdown', 'mdx', 'rst', 'log', 'csv', 'tsv',
  'json', 'jsonc', 'json5', 'yml', 'yaml', 'toml', 'ini', 'cfg', 'conf', 'env',
  'xml', 'html', 'htm', 'css', 'scss', 'sass', 'less', 'svg',
  'js', 'mjs', 'cjs', 'jsx', 'ts', 'mts', 'cts', 'tsx', 'vue', 'svelte',
  'py', 'rb', 'php', 'java', 'kt', 'swift', 'go', 'rs', 'c', 'h', 'cc', 'cpp', 'hpp', 'cs',
  'sh', 'bash', 'zsh', 'fish', 'bat', 'ps1', 'sql', 'graphql', 'gql', 'proto',
  'patch', 'diff', 'properties', 'gradle', 'tex', 'lock', 'gitignore', 'editorconfig',
];

/* -------------------------------------------------------------------------- */
/* State                                                                      */
/* -------------------------------------------------------------------------- */

let mainWindow: BrowserWindow | null = null;
let rendererReady = false;
let readyFallbackTimer: NodeJS.Timeout | null = null;
/** Whether an editable field currently has focus (reported by preload). */
let focusedEditable = false;
const pendingOpenPaths: string[] = [];
const pendingMenuCommands: MenuCommand[] = [];
let lastDialogDir: string | null = null;
let lastExportDir: string | null = null;

/* -------------------------------------------------------------------------- */
/* Errors                                                                     */
/* -------------------------------------------------------------------------- */

class AppError extends Error {
  readonly code: ReadFileError['code'];

  constructor(code: ReadFileError['code'], message: string) {
    super(message);
    this.name = 'AppError';
    this.code = code;
  }
}

function toIpcError(error: unknown): IpcErrorPayload {
  if (error instanceof EncodingError) return { code: error.code, message: error.message };
  if (error instanceof AppError) return { code: error.code, message: error.message };
  const err = error as NodeJS.ErrnoException | undefined;
  const rawCode = err?.code;
  const rawMessage = typeof err?.message === 'string' ? err.message : '';
  if (rawCode === 'ENOENT') return { code: 'NOT_FOUND', message: '找不到文件，可能已被移动或删除。' };
  if (rawCode === 'EACCES' || rawCode === 'EPERM') {
    return { code: 'PERMISSION', message: '没有访问该文件的权限，请检查文件权限后重试。' };
  }
  if (rawMessage && !/^(ENOENT|EACCES|EPERM|EISDIR|ENOTDIR|ENOSPC|EROFS|EBUSY|EMFILE|EINVAL|UNKNOWN)/.test(rawMessage)) {
    return { code: 'UNKNOWN', message: rawMessage };
  }
  return { code: 'UNKNOWN', message: '操作失败，请稍后重试。' };
}

function readFsError(error: unknown, filePath: string, action: 'read' | 'write'): AppError {
  const name = path.basename(filePath) || filePath;
  const err = error as NodeJS.ErrnoException | undefined;
  const code = err?.code;
  const detail = err?.message ?? '未知错误';
  if (code === 'ENOENT') {
    if (action === 'write') {
      return new AppError(
        'NOT_FOUND',
        `保存位置不存在：${path.dirname(filePath)}。请确认文件夹是否存在后重试。`,
      );
    }
    return new AppError('NOT_FOUND', `找不到文件「${name}」（${filePath}）。文件可能已被移动或删除。`);
  }
  if (code === 'EACCES' || code === 'EPERM') {
    return action === 'write'
      ? new AppError('PERMISSION', `没有写入「${name}」的权限。请检查文件或所在文件夹的权限后重试。`)
      : new AppError('PERMISSION', `没有读取「${name}」的权限。请检查文件权限后重试。`);
  }
  if (code === 'EISDIR') {
    return new AppError('UNKNOWN', `「${name}」是一个文件夹，请选择具体文件。`);
  }
  if (code === 'ENOTDIR') {
    return new AppError('UNKNOWN', `路径无效：${filePath}`);
  }
  if (code === 'ENOSPC') {
    return new AppError('UNKNOWN', '磁盘空间不足，无法完成保存。请清理磁盘空间后重试。');
  }
  if (code === 'EROFS') {
    return new AppError('UNKNOWN', '目标磁盘为只读，无法写入文件。');
  }
  return new AppError(
    'UNKNOWN',
    action === 'write' ? `写入文件「${name}」失败：${detail}` : `读取文件「${name}」失败：${detail}`,
  );
}

/* -------------------------------------------------------------------------- */
/* Small helpers                                                              */
/* -------------------------------------------------------------------------- */

function getWindow(): BrowserWindow | null {
  return mainWindow && !mainWindow.isDestroyed() ? mainWindow : null;
}

function getBackgroundColor(): string {
  return nativeTheme.shouldUseDarkColors ? DARK_BACKGROUND : LIGHT_BACKGROUND;
}

interface InitialWindowGeometry {
  x: number;
  y: number;
  width: number;
  height: number;
  /** Let the custom geometry win over macOS's automatic window clamping. */
  allowLargerThanScreen: boolean;
}

/**
 * Initial window geometry. The design target is 1440x900, but on smaller
 * displays we shrink it to fit the work area (leaving a 48px margin) and center
 * it inside the work area instead of letting macOS clamp it unpredictably.
 *
 * `enableLargerThanScreen` is enabled only when the computed size already fits
 * inside the work area: on some display setups macOS otherwise shrinks a
 * perfectly fitting window to an arbitrary width on show. It also lets tests
 * resize the window to 1440x900 for screenshots. Must run after app ready.
 */
function getInitialWindowGeometry(): InitialWindowGeometry {
  let workArea = { x: 0, y: 0, width: DEFAULT_WINDOW_WIDTH, height: DEFAULT_WINDOW_HEIGHT };
  try {
    const display = screen.getPrimaryDisplay();
    workArea = { x: display.workArea.x, y: display.workArea.y, ...display.workAreaSize };
  } catch {
    /* fall back to the design size */
  }
  const width = Math.min(
    DEFAULT_WINDOW_WIDTH,
    Math.max(MIN_WINDOW_WIDTH, Math.round(workArea.width) - SCREEN_MARGIN),
  );
  const height = Math.min(
    DEFAULT_WINDOW_HEIGHT,
    Math.max(MIN_WINDOW_HEIGHT, Math.round(workArea.height) - SCREEN_MARGIN),
  );
  const fitsWorkArea = width <= workArea.width && height <= workArea.height;
  const x = Math.round(workArea.x + Math.max(0, (workArea.width - width) / 2));
  const y = Math.round(workArea.y + Math.max(0, (workArea.height - height) / 2));
  return { x, y, width, height, allowLargerThanScreen: fitsWorkArea };
}

function expandHome(raw: string): string {
  if (raw === '~') return os.homedir();
  if (raw.startsWith('~/') || raw.startsWith('~\\')) return path.join(os.homedir(), raw.slice(2));
  return raw;
}

function normalizeUserPath(raw: string, cwd: string = process.cwd()): string {
  const expanded = expandHome(raw);
  return path.isAbsolute(expanded) ? path.normalize(expanded) : path.resolve(cwd, expanded);
}

function safeAppPath(): string | null {
  try {
    return path.resolve(app.getAppPath());
  } catch {
    return null;
  }
}

function documentsDir(): string {
  try {
    const dir = app.getPath('documents');
    if (dir && existsSync(dir)) return dir;
  } catch {
    /* ignore */
  }
  return os.homedir();
}

/** Pick the first existing directory from the candidates, else Documents. */
function pickExistingDir(...candidates: Array<string | null | undefined>): string {
  for (const candidate of candidates) {
    if (candidate && existsSync(candidate)) return candidate;
  }
  return documentsDir();
}

function sanitizeSuggestedName(name: string, fallback: string): string {
  let base = '';
  try {
    base = path.basename(String(name ?? '').replace(/\\/g, '/'));
  } catch {
    base = '';
  }
  base = base.replace(/[\u0000-\u001f\u007f<>:"|?*]/g, '').trim();
  if (!base || base === '.' || base === '..') base = fallback;
  return base.slice(0, 200);
}

/** Append the suggested file extension when the chosen name has none. */
function withDefaultExtension(targetPath: string, sourceName?: string | null): string {
  if (path.extname(targetPath)) return targetPath;
  const base = path.basename(targetPath);
  if (base.startsWith('.')) return targetPath;
  const ext = sourceName ? path.extname(sourceName) : '';
  if (ext && /^\.[A-Za-z0-9]{1,12}$/.test(ext)) return `${targetPath}${ext}`;
  return targetPath;
}

function textFileFilters(): FileFilter[] {
  return [
    { name: '文本文件', extensions: TEXT_EXTENSIONS },
    { name: '所有文件', extensions: ['*'] },
  ];
}

function showSaveDialogSafe(options: SaveDialogOptions): Promise<Electron.SaveDialogReturnValue> {
  const win = getWindow();
  return win ? dialog.showSaveDialog(win, options) : dialog.showSaveDialog(options);
}

function showOpenDialogSafe(options: OpenDialogOptions): Promise<Electron.OpenDialogReturnValue> {
  const win = getWindow();
  return win ? dialog.showOpenDialog(win, options) : dialog.showOpenDialog(options);
}

/* -------------------------------------------------------------------------- */
/* Opening / reading files                                                    */
/* -------------------------------------------------------------------------- */

async function readOpenedFile(rawPath: string): Promise<OpenedFile> {
  const filePath = normalizeUserPath(rawPath);
  const name = path.basename(filePath) || filePath;

  let stat;
  try {
    stat = await fsp.stat(filePath);
  } catch (error) {
    throw readFsError(error, filePath, 'read');
  }
  if (stat.isDirectory()) {
    throw new AppError('UNKNOWN', `「${name}」是一个文件夹，请选择具体文本文件。`);
  }
  if (!stat.isFile()) {
    throw new AppError('UNKNOWN', `「${name}」不是普通文件，无法作为文本对比。`);
  }
  if (stat.size > MAX_FILE_SIZE) {
    throw new AppError(
      'TOO_LARGE',
      `文件「${name}」大小为 ${formatByteSize(stat.size)}，超过 ${formatByteSize(MAX_FILE_SIZE)} 的文本对比上限。请拆分文件或改用更小的文件。`,
    );
  }

  let buffer: Buffer;
  try {
    buffer = await fsp.readFile(filePath);
  } catch (error) {
    throw readFsError(error, filePath, 'read');
  }

  let decoded;
  try {
    decoded = decodeBuffer(buffer, { fileName: name, fileSize: stat.size, maxFileSize: MAX_FILE_SIZE });
  } catch (error) {
    if (error instanceof EncodingError) throw new AppError(error.code, error.message);
    throw new AppError('UNKNOWN', `读取文件「${name}」失败：${(error as Error)?.message ?? '未知错误'}`);
  }

  lastDialogDir = path.dirname(filePath);
  return {
    path: filePath,
    name,
    text: decoded.text,
    eol: decoded.eol,
    encoding: decoded.encoding,
    encodingId: decoded.encodingId,
    bom: decoded.bom,
    size: decoded.size,
    modifiedAt: Math.round(stat.mtimeMs),
  };
}

async function handleOpenFileDialog(raw: unknown): Promise<OpenedFile | null> {
  const payload = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const side: Side | null = payload.side === 'left' ? 'left' : payload.side === 'right' ? 'right' : null;
  if (!side) throw new AppError('UNKNOWN', '无效的文件侧别。');

  const defaultPath = pickExistingDir(lastDialogDir);
  const result = await showOpenDialogSafe({
    title: side === 'left' ? '打开左侧文件' : '打开右侧文件',
    buttonLabel: '打开',
    defaultPath,
    properties: ['openFile'],
    filters: textFileFilters(),
  });
  if (result.canceled || result.filePaths.length === 0) return null;
  const selected = result.filePaths[0];
  lastDialogDir = path.dirname(selected);
  return readOpenedFile(selected);
}

async function handleReadFile(raw: unknown): Promise<OpenedFile> {
  const payload = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const rawPath = payload.path;
  if (typeof rawPath !== 'string' || rawPath.trim() === '') {
    throw new AppError('UNKNOWN', '文件路径无效，无法读取文件。');
  }
  return readOpenedFile(rawPath);
}

/* -------------------------------------------------------------------------- */
/* Saving / exporting                                                         */
/* -------------------------------------------------------------------------- */

interface ParsedSaveRequest {
  path: string | null;
  text: string;
  eol: '\n' | '\r\n' | '\r';
  encodingId: string;
  bom: boolean;
  suggestedName: string;
  saveAs: boolean;
}

function parseSaveRequest(raw: unknown): ParsedSaveRequest {
  const payload = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  if (typeof payload.text !== 'string') {
    throw new AppError('UNKNOWN', '保存内容无效，无法保存文件。');
  }
  const requestedEncoding = typeof payload.encodingId === 'string' && payload.encodingId.trim()
    ? payload.encodingId
    : 'utf8';
  const encodingId = resolveEncodingId(requestedEncoding);
  if (!encodingId) {
    throw new AppError('UNKNOWN', `不支持的保存编码「${requestedEncoding}」。请改用 UTF-8 后重试。`);
  }
  const requestedPath = typeof payload.path === 'string' && payload.path.trim() !== '' ? payload.path : null;
  const eol = safeEol(typeof payload.eol === 'string' ? payload.eol : '\n');
  const bom = encodingSupportsBom(encodingId) && Boolean(payload.bom);
  const fallbackName = requestedPath ? path.basename(normalizeUserPath(requestedPath)) : '未命名.txt';
  const suggestedName = sanitizeSuggestedName(
    typeof payload.suggestedName === 'string' && payload.suggestedName.trim() ? payload.suggestedName : '',
    fallbackName,
  );
  return {
    path: requestedPath,
    text: payload.text,
    eol,
    encodingId,
    bom,
    suggestedName,
    saveAs: Boolean(payload.saveAs),
  };
}

async function handleSaveFile(raw: unknown): Promise<SaveFileResult> {
  const request = parseSaveRequest(raw);
  let targetPath: string | null = null;

  if (request.path && !request.saveAs) {
    targetPath = normalizeUserPath(request.path);
    // Refuse to overwrite a directory; a missing file is fine (recreated).
    try {
      const stat = await fsp.stat(targetPath);
      if (stat.isDirectory()) {
        throw new AppError(
          'UNKNOWN',
          `「${path.basename(targetPath)}」是一个文件夹，无法保存为文件。请更换文件名后重试。`,
        );
      }
    } catch (error) {
      if (error instanceof AppError) throw error;
      // ENOENT: the file was removed after opening; writing recreates it.
    }
  } else {
    const existingDir = request.path ? path.dirname(normalizeUserPath(request.path)) : null;
    const baseDir = pickExistingDir(existingDir, lastDialogDir);
    const result = await showSaveDialogSafe({
      title: '保存文件',
      buttonLabel: '保存',
      defaultPath: path.join(baseDir, request.suggestedName),
      filters: textFileFilters(),
    });
    if (result.canceled || !result.filePath) return { canceled: true };
    targetPath = withDefaultExtension(result.filePath, request.suggestedName);
  }

  if (!targetPath) return { canceled: true };
  const filePath = targetPath;
  const name = path.basename(filePath) || filePath;

  let bytes: Buffer;
  try {
    bytes = encodeText(request.text, { encodingId: request.encodingId, bom: request.bom, eol: request.eol });
  } catch (error) {
    if (error instanceof EncodingError) throw new AppError(error.code, error.message);
    throw new AppError('UNKNOWN', `编码转换失败，无法保存「${name}」：${(error as Error)?.message ?? '未知错误'}`);
  }

  try {
    await fsp.writeFile(filePath, bytes);
  } catch (error) {
    throw readFsError(error, filePath, 'write');
  }

  let modifiedAt = Date.now();
  try {
    const stat = await fsp.stat(filePath);
    modifiedAt = Math.round(stat.mtimeMs);
  } catch {
    /* keep current time */
  }
  lastDialogDir = path.dirname(filePath);

  return {
    path: filePath,
    name,
    size: bytes.length,
    modifiedAt,
    encoding: getEncodingName(request.encodingId),
    encodingId: request.encodingId,
    bom: request.bom,
    eol: request.eol,
  };
}

async function handleExportFile(raw: unknown): Promise<ExportFileResult> {
  const payload = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const content = typeof payload.content === 'string' ? payload.content : '';
  const rawSuggested = typeof payload.suggestedName === 'string' && payload.suggestedName.trim()
    ? payload.suggestedName
    : 'export.txt';
  const suggestedName = sanitizeSuggestedName(rawSuggested, 'export.txt');
  const filterName = typeof payload.filterName === 'string' && payload.filterName.trim()
    ? payload.filterName.trim()
    : '导出文件';
  let extensions = Array.isArray(payload.extensions)
    ? payload.extensions
        .filter((ext): ext is string => typeof ext === 'string')
        .map((ext) => ext.trim().replace(/^\.+/, '').toLowerCase())
        .filter((ext) => /^[a-z0-9][a-z0-9_-]{0,15}$/.test(ext) || ext === '*')
        .slice(0, 8)
    : [];
  if (extensions.length === 0) extensions = ['*'];

  const baseDir = pickExistingDir(lastExportDir, lastDialogDir);
  const filters: FileFilter[] = [{ name: filterName, extensions }];
  if (!(extensions.length === 1 && extensions[0] === '*')) {
    filters.push({ name: '所有文件', extensions: ['*'] });
  }

  const result = await showSaveDialogSafe({
    title: '导出文件',
    buttonLabel: '导出',
    defaultPath: path.join(baseDir, suggestedName),
    filters,
  });
  if (result.canceled || !result.filePath) return { canceled: true };

  const targetPath = withDefaultExtension(result.filePath, suggestedName);
  try {
    await fsp.writeFile(targetPath, Buffer.from(content, 'utf8'));
  } catch (error) {
    throw readFsError(error, targetPath, 'write');
  }
  lastExportDir = path.dirname(targetPath);
  return { path: targetPath };
}

async function handleRevealInFinder(raw: unknown): Promise<null> {
  const payload = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const rawPath = payload.path;
  if (typeof rawPath !== 'string' || rawPath.trim() === '') {
    throw new AppError('UNKNOWN', '文件路径无效，无法在访达中显示。');
  }
  const target = normalizeUserPath(rawPath);
  let stat;
  try {
    stat = await fsp.stat(target);
  } catch (error) {
    throw readFsError(error, target, 'read');
  }
  if (stat.isDirectory()) {
    const errorMessage = await shell.openPath(target);
    if (errorMessage) {
      throw new AppError('UNKNOWN', `无法在访达中打开文件夹：${errorMessage}`);
    }
  } else {
    shell.showItemInFolder(target);
  }
  return null;
}

/* -------------------------------------------------------------------------- */
/* Renderer messaging                                                         */
/* -------------------------------------------------------------------------- */

function clearReadyFallback(): void {
  if (readyFallbackTimer) {
    clearTimeout(readyFallbackTimer);
    readyFallbackTimer = null;
  }
}

function scheduleReadyFallback(): void {
  clearReadyFallback();
  if (rendererReady) return;
  readyFallbackTimer = setTimeout(() => {
    readyFallbackTimer = null;
    if (rendererReady) return;
    const win = getWindow();
    if (!win || win.webContents.isDestroyed()) return;
    // The UI failed to call ready() (e.g. an error page or a slow boot):
    // still flush queued CLI/open-file requests so the app never appears dead.
    console.warn('[main] renderer did not signal ready in time; flushing queued events');
    markRendererReady();
  }, READY_FALLBACK_MS);
}

function markRendererReady(): void {
  if (rendererReady) return;
  rendererReady = true;
  clearReadyFallback();
  const win = getWindow();
  if (!win || win.webContents.isDestroyed()) return;

  if (pendingOpenPaths.length > 0) {
    const paths = pendingOpenPaths.splice(0, pendingOpenPaths.length);
    win.webContents.send(IPC.openFiles, paths);
  }
  if (pendingMenuCommands.length > 0) {
    const commands = pendingMenuCommands.splice(0, pendingMenuCommands.length);
    for (const command of commands) {
      if (win.webContents.isDestroyed()) break;
      win.webContents.send(IPC.menuCommand, command);
    }
  }
}

function resetRendererReady(): void {
  rendererReady = false;
  focusedEditable = false;
  clearReadyFallback();
}

function sendMenuCommand(command: MenuCommand): void {
  if (!isMenuCommand(command)) return;
  const win = getWindow();
  if (win && rendererReady && !win.webContents.isDestroyed()) {
    win.webContents.send(IPC.menuCommand, command);
    return;
  }
  if (pendingMenuCommands.length < 10) pendingMenuCommands.push(command);
}

function focusWindow(win: BrowserWindow): void {
  if (win.isDestroyed()) return;
  if (win.isMinimized()) win.restore();
  if (!win.isVisible()) win.show();
  if (isMac) {
    try {
      app.focus({ steal: true });
    } catch {
      /* ignore */
    }
  }
  win.focus();
}

/**
 * Deliver opened file paths to the renderer, buffering them when the UI is not
 * ready yet. At most two paths are forwarded so the renderer's 1 -> left,
 * 2 -> left + right mapping always applies.
 */
function handleOpenPaths(paths: string[], cwd?: string): void {
  const resolved: string[] = [];
  for (const raw of paths) {
    if (typeof raw !== 'string' || raw.trim() === '') continue;
    const normalized = normalizeUserPath(raw, cwd ?? process.cwd());
    resolved.push(normalized);
    if (resolved.length >= 2) break;
  }
  if (resolved.length === 0) return;

  const win = getWindow();
  if (win && rendererReady && !win.webContents.isDestroyed()) {
    focusWindow(win);
    win.webContents.send(IPC.openFiles, resolved);
    return;
  }

  for (const item of resolved) {
    if (pendingOpenPaths.length >= 2) break;
    if (!pendingOpenPaths.includes(item)) pendingOpenPaths.push(item);
  }
  if (!win && app.isReady()) {
    createWindow();
  }
}

/* -------------------------------------------------------------------------- */
/* CLI / open-file argument parsing                                           */
/* -------------------------------------------------------------------------- */

/**
 * Extract opened file paths from a process argv. Supports:
 *   --open-left=path, --open-left path
 *   --open-right=path, --open-right path
 *   positional paths (after filtering Electron's own flags / app path)
 * Explicit --open-left / --open-right keep their sides; positional arguments
 * fill whichever side is still empty in order.
 */
export function parseOpenPaths(argv: string[], cwd: string = process.cwd()): string[] {
  const args = argv.slice(1);
  let left: string | null = null;
  let right: string | null = null;
  const positional: string[] = [];
  let afterSeparator = false;
  // When launched as `electron .` the first non-flag argument is the app path.
  let skipAppPath = Boolean(process.defaultApp);
  const appPathResolved = safeAppPath();

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (typeof arg !== 'string') continue;
    if (!afterSeparator) {
      if (arg === '--') {
        afterSeparator = true;
        continue;
      }
      if (arg.startsWith('--open-left=')) {
        const value = arg.slice('--open-left='.length);
        if (value) left = value;
        continue;
      }
      if (arg === '--open-left') {
        const value = args[i + 1];
        if (value && !value.startsWith('--')) {
          left = value;
          i += 1;
        }
        continue;
      }
      if (arg.startsWith('--open-right=')) {
        const value = arg.slice('--open-right='.length);
        if (value) right = value;
        continue;
      }
      if (arg === '--open-right') {
        const value = args[i + 1];
        if (value && !value.startsWith('--')) {
          right = value;
          i += 1;
        }
        continue;
      }
      if (arg.startsWith('-')) continue;
      if (skipAppPath) {
        skipAppPath = false;
        continue;
      }
    }
    positional.push(arg);
  }

  const resolve = (value: string | null): string | null => {
    if (!value || value.trim() === '') return null;
    const normalized = normalizeUserPath(value, cwd);
    if (appPathResolved && normalized === appPathResolved) return null;
    return normalized;
  };

  left = resolve(left);
  right = resolve(right);
  const remaining = positional
    .map((item) => resolve(item))
    .filter((item): item is string => Boolean(item));

  for (const item of remaining) {
    if (!left) left = item;
    else if (!right) right = item;
    else break;
  }

  const result: string[] = [];
  if (left) result.push(left);
  if (right) result.push(right);
  return result;
}

/* -------------------------------------------------------------------------- */
/* Window                                                                     */
/* -------------------------------------------------------------------------- */

function buildLoadErrorPage(targetUrl: string, errorCode: number, errorDescription: string): string {
  const escape = (value: string): string =>
    value.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch] ?? ch);
  const html = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>${escape(APP_TITLE)}</title>
<style>
  :root { color-scheme: dark; }
  body { margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center; background: #0b0e13; color: #eef1f6; font: 14px/1.6 -apple-system, 'PingFang SC', sans-serif; }
  .card { max-width: 560px; padding: 32px 36px; border: 1px solid #283140; border-radius: 14px; background: #10141b; }
  h1 { margin: 0 0 10px; font-size: 18px; }
  p { margin: 8px 0; color: #a8b2c2; }
  code { padding: 2px 6px; border-radius: 5px; background: #1b2230; color: #eef1f6; font-family: ui-monospace, Menlo, monospace; font-size: 12px; }
  .detail { margin-top: 14px; font-size: 12px; color: #7d889b; word-break: break-all; }
</style></head>
<body><div class="card">
  <h1>界面资源尚未就绪</h1>
  <p>DiffCompare 无法加载渲染界面。请先在项目目录运行 <code>npm run build</code> 生成 <code>dist/index.html</code>，或使用 <code>npm run dev</code> 启动开发环境。</p>
  <div class="detail">目标：${escape(targetUrl)}<br>错误：${escape(errorDescription || '加载失败')}（${errorCode}）</div>
</div></body></html>`;
  return `data:text/html;charset=utf-8,${encodeURIComponent(html)}`;
}

function createWindow(): BrowserWindow {
  const existing = getWindow();
  if (existing) return existing;

  resetRendererReady();
  const initialGeometry = getInitialWindowGeometry();
  const win = new BrowserWindow({
    x: initialGeometry.x,
    y: initialGeometry.y,
    width: initialGeometry.width,
    height: initialGeometry.height,
    minWidth: MIN_WINDOW_WIDTH,
    minHeight: MIN_WINDOW_HEIGHT,
    enableLargerThanScreen: initialGeometry.allowLargerThanScreen,
    show: false,
    title: APP_TITLE,
    backgroundColor: getBackgroundColor(),
    acceptFirstMouse: true,
    resizable: true,
    fullscreenable: true,
    // Frameless window: the renderer draws its own window controls in the
    // titlebar row (close / minimize / fullscreen-maximize), so the brand,
    // actions and controls always share one row and fullscreen can hide the
    // whole bar without leaving a reserved traffic-light gap.
    frame: false,
    roundedCorners: true,
    hasShadow: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: false,
      spellcheck: false,
      devTools: true,
      navigateOnDragDrop: false,
    },
  });
  mainWindow = win;

  for (const eventName of [
    'enter-full-screen',
    'leave-full-screen',
    'maximize',
    'unmaximize',
    'focus',
    'blur',
  ] as const) {
    win.on(eventName as never, () => broadcastWindowState());
  }

  let showingErrorPage = false;
  let showFallback: NodeJS.Timeout | null = null;

  win.once('ready-to-show', () => {
    if (win.isDestroyed()) return;
    if (showFallback) {
      clearTimeout(showFallback);
      showFallback = null;
    }
    win.show();
    win.focus();
  });
  // Safety net: never leave the app running with an invisible window.
  showFallback = setTimeout(() => {
    showFallback = null;
    if (!win.isDestroyed() && !win.isVisible()) {
      win.show();
      win.focus();
    }
  }, 5000);

  const distIndex = path.join(__dirname, '..', 'dist', 'index.html');
  const targetUrl = DEV_SERVER_URL || `file://${distIndex}`;

  win.webContents.on('did-start-loading', () => {
    if (getWindow() !== win) return;
    resetRendererReady();
  });
  win.webContents.on('did-finish-load', () => {
    if (getWindow() !== win) return;
    scheduleReadyFallback();
  });
  win.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
    if (getWindow() !== win || !isMainFrame || errorCode === -3) return;
    if (showingErrorPage || (validatedURL ?? '').startsWith('data:')) return;
    showingErrorPage = true;
    console.error(`[main] failed to load ${validatedURL}: ${errorDescription} (${errorCode})`);
    void win.loadURL(buildLoadErrorPage(validatedURL || targetUrl, errorCode, errorDescription)).catch((error) => {
      console.error('[main] failed to show load error page', error);
    });
  });

  // Keep the native window title stable (the custom title bar owns branding).
  win.on('page-title-updated', (event) => {
    event.preventDefault();
  });

  // Native right-click menu for editable fields and selected text.
  win.webContents.on('context-menu', (_event, params) => {
    try {
      const menu = buildContextMenu(params);
      if (menu) menu.popup({ window: win });
    } catch (error) {
      console.error('[main] failed to build context menu', error);
    }
  });

  // Native shortcut handling. Real key presses reach both the native menu and
  // the renderer keydown listener in Electron, so we consume them here first
  // and emit exactly one menu:command (see electron/shortcuts.ts). Playwright
  // / CDP key events bypass this hook and are handled by the renderer keydown.
  win.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown' || getWindow() !== win) return;
    const shortcut = matchShortcut(
      {
        code: input.code,
        key: input.key,
        meta: input.meta,
        control: input.control,
        alt: input.alt,
        shift: input.shift,
      },
      process.platform,
    );
    if (!shortcut) return;

    if (focusedEditable && shortcut.editable === 'native') {
      // Preserve native text editing for Cmd+Z / Cmd+Shift+Z and let
      // Alt+Up/Down move by paragraph inside a textarea / input.
      if (shortcut.command === 'undo') {
        event.preventDefault();
        win.webContents.undo();
        return;
      }
      if (shortcut.command === 'redo') {
        event.preventDefault();
        win.webContents.redo();
        return;
      }
      return;
    }

    event.preventDefault();
    sendMenuCommand(shortcut.command);
  });

  win.on('closed', () => {
    if (showFallback) {
      clearTimeout(showFallback);
      showFallback = null;
    }
    if (getWindow() === win) mainWindow = null;
    resetRendererReady();
    clearReadyFallback();
  });

  if (DEV_SERVER_URL) {
    void win.loadURL(DEV_SERVER_URL).catch((error) => {
      console.error('[main] failed to load dev server URL', error);
    });
  } else {
    void win.loadFile(distIndex).catch((error) => {
      console.error(`[main] failed to load ${distIndex}:`, error);
      if (!win.isDestroyed() && !showingErrorPage) {
        showingErrorPage = true;
        void win.loadURL(buildLoadErrorPage(targetUrl, -6, error instanceof Error ? error.message : String(error)));
      }
    });
  }

  return win;
}

/* -------------------------------------------------------------------------- */
/* Security                                                                   */
/* -------------------------------------------------------------------------- */

function isInternalUrl(raw: string): boolean {
  try {
    const url = new URL(raw);
    if (DEV_SERVER_URL) {
      const dev = new URL(DEV_SERVER_URL);
      return url.origin === dev.origin;
    }
    if (url.protocol !== 'file:') return false;
    // Production: only allow pages inside our own dist/ bundle.
    const distDir = path.join(__dirname, '..', 'dist');
    const distUrl = pathToFileURL(distDir).href.replace(/\/?$/, '/');
    return url.href.startsWith(distUrl) || url.href === pathToFileURL(path.join(distDir, 'index.html')).href;
  } catch {
    return false;
  }
}

function openExternalUrl(raw: string): void {
  try {
    const url = new URL(raw);
    if (url.protocol === 'http:' || url.protocol === 'https:' || url.protocol === 'mailto:') {
      void shell.openExternal(raw).catch((error) => {
        console.error('[security] failed to open external URL', error);
      });
    }
  } catch {
    /* ignore malformed URLs */
  }
}

function setupSecurity(): void {
  app.on('web-contents-created', (_event, contents) => {
    contents.setWindowOpenHandler(({ url }) => {
      openExternalUrl(url);
      return { action: 'deny' };
    });
    contents.on('will-navigate', (event, url) => {
      if (isInternalUrl(url)) return;
      event.preventDefault();
      openExternalUrl(url);
    });
    contents.on('will-attach-webview', (event) => {
      event.preventDefault();
    });
  });

  try {
    session.defaultSession.setPermissionRequestHandler((_webContents, _permission, callback) => callback(false));
    session.defaultSession.setPermissionCheckHandler(() => false);
  } catch (error) {
    console.error('[security] failed to install permission handlers', error);
  }
}

/* -------------------------------------------------------------------------- */
/* IPC                                                                        */
/* -------------------------------------------------------------------------- */

function isTrustedSender(sender: WebContents | null | undefined): boolean {
  const win = getWindow();
  return Boolean(win && sender && win.webContents === sender);
}

function ok<T>(data: T): IpcResult<T> {
  return { ok: true, data };
}

function fail(error: unknown): IpcResult<never> {
  return { ok: false, error: toIpcError(error) };
}

function safeHandle<T>(
  channel: string,
  handler: (event: IpcMainInvokeEvent, payload: unknown) => Promise<T> | T,
): void {
  ipcMain.handle(channel, async (event, payload) => {
    try {
      if (!isTrustedSender(event.sender)) {
        throw new AppError('UNKNOWN', '未授权的调用来源，已拒绝该操作。');
      }
      return ok(await handler(event, payload));
    } catch (error) {
      if (!(error instanceof AppError) && !(error instanceof EncodingError)) {
        console.error(`[ipc] ${channel} failed:`, error);
      }
      return fail(error);
    }
  });
}

/* -------------------------------------------------------------------------- */
/* Custom window chrome                                                       */
/* -------------------------------------------------------------------------- */

function readWindowState(): WindowState {
  const win = getWindow();
  if (!win || win.isDestroyed()) {
    return { fullscreen: false, maximized: false, focused: false };
  }
  return {
    fullscreen: win.isFullScreen(),
    maximized: win.isMaximized(),
    focused: win.isFocused(),
  };
}

function broadcastWindowState(): void {
  const win = getWindow();
  if (!win || win.isDestroyed() || win.webContents.isDestroyed()) return;
  try {
    win.webContents.send(IPC.windowState, readWindowState());
  } catch {
    /* window may be tearing down */
  }
}

function isTrustedWindowSender(sender: Electron.WebContents): boolean {
  return isTrustedSender(sender);
}

function registerWindowControlHandlers(): void {
  ipcMain.on(IPC.windowMinimize, (event) => {
    if (!isTrustedWindowSender(event.sender)) return;
    const win = getWindow();
    if (win && !win.isDestroyed()) win.minimize();
  });

  ipcMain.on(IPC.windowToggleMaximize, (event) => {
    if (!isTrustedWindowSender(event.sender)) return;
    const win = getWindow();
    if (!win || win.isDestroyed()) return;
    if (win.isFullScreen()) {
      win.setFullScreen(false);
    } else if (win.isMaximized()) {
      win.unmaximize();
    } else {
      win.maximize();
    }
  });

  ipcMain.on(IPC.windowToggleFullscreen, (event) => {
    if (!isTrustedWindowSender(event.sender)) return;
    const win = getWindow();
    if (win && !win.isDestroyed()) win.setFullScreen(!win.isFullScreen());
  });

  ipcMain.on(IPC.windowClose, (event) => {
    if (!isTrustedWindowSender(event.sender)) return;
    const win = getWindow();
    if (win && !win.isDestroyed()) win.close();
  });
}

function registerIpcHandlers(): void {
  registerWindowControlHandlers();
  safeHandle(IPC.windowGetState, () => readWindowState());
  safeHandle(IPC.openDialog, (_event, payload) => handleOpenFileDialog(payload));
  safeHandle(IPC.readFile, (_event, payload) => handleReadFile(payload));
  safeHandle(IPC.saveFile, (_event, payload) => handleSaveFile(payload));
  safeHandle(IPC.exportFile, (_event, payload) => handleExportFile(payload));
  safeHandle(IPC.revealInFinder, (_event, payload) => handleRevealInFinder(payload));

  ipcMain.on(IPC.ready, (event) => {
    if (!isTrustedSender(event.sender)) return;
    markRendererReady();
  });

  // Internal focus report from preload (editable-aware shortcuts only).
  ipcMain.on(IPC.focusState, (event, payload) => {
    if (!isTrustedSender(event.sender)) return;
    focusedEditable = Boolean((payload as { editable?: unknown } | null)?.editable);
  });
}

/* -------------------------------------------------------------------------- */
/* App lifecycle                                                              */
/* -------------------------------------------------------------------------- */

function setAboutPanel(): void {
  try {
    app.setAboutPanelOptions({
      applicationName: APP_NAME,
      applicationVersion: APP_VERSION,
      version: APP_VERSION,
      copyright: `© ${new Date().getFullYear()} ${APP_NAME}`,
      credits: '让每一处差异，清晰可见。\n专注文本对比 · 行级对齐 · 词级高亮 · 一键合并',
      authors: [APP_NAME],
    });
  } catch (error) {
    console.error('[main] failed to set about panel options', error);
  }
}

function setupApplicationMenu(): void {
  try {
    const menu = buildApplicationMenu({ sendCommand: sendMenuCommand, isDev });
    Menu.setApplicationMenu(menu);
  } catch (error) {
    console.error('[main] failed to build application menu', error);
  }
}

async function onReady(): Promise<void> {
  setAboutPanel();
  if (isMac && !app.isPackaged) {
    try {
      const devIcon = path.join(app.getAppPath(), 'build', 'icon-1024.png');
      if (existsSync(devIcon) && app.dock) app.dock.setIcon(devIcon);
    } catch {
      /* dev icon is cosmetic only */
    }
  }

  setupSecurity();
  registerIpcHandlers();
  setupApplicationMenu();
  createWindow();

  nativeTheme.on('updated', () => {
    const background = getBackgroundColor();
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) win.setBackgroundColor(background);
    }
  });

  const initialPaths = parseOpenPaths(process.argv, process.cwd());
  if (initialPaths.length > 0) handleOpenPaths(initialPaths);
}

// Use a stable application name (menu label, about panel, userData folder, and
// packaged bundle name all agree). Development runs keep their own profile so
// local testing never leaks recent comparisons or preferences into the
// installed app's first launch.
const hasExplicitUserDataDir = process.argv.some(
  (arg) => arg === '--user-data-dir' || arg.startsWith('--user-data-dir='),
);
if (!app.isPackaged && !hasExplicitUserDataDir) {
  try {
    app.setPath('userData', path.join(app.getPath('appData'), `${APP_NAME} Dev`));
  } catch (error) {
    console.warn('[main] could not isolate development userData:', error);
  }
}
app.setName(APP_NAME);

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', (_event, argv, workingDirectory) => {
    const win = getWindow();
    if (win) focusWindow(win);
    const paths = parseOpenPaths(argv, workingDirectory || process.cwd());
    if (paths.length > 0) {
      handleOpenPaths(paths);
    } else if (!win && app.isReady()) {
      createWindow();
    }
  });

  // macOS: files opened from Finder / `open -a` arrive before or after ready.
  app.on('open-file', (event, filePath) => {
    event.preventDefault();
    if (typeof filePath === 'string' && filePath) handleOpenPaths([filePath]);
  });

  // Single-window utility: closing the last window quits the app on every
  // platform (keeps `npm run start` and dev sessions predictable).
  app.on('window-all-closed', () => {
    app.quit();
  });

  app.on('activate', () => {
    const win = getWindow();
    if (win) focusWindow(win);
    else if (app.isReady()) createWindow();
  });

  app
    .whenReady()
    .then(onReady)
    .catch((error) => {
      console.error('[main] failed to start DiffCompare:', error);
      app.quit();
    });
}
