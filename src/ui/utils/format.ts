import type { Eol, Side } from '../../shared/contracts';
import type { DiffBlock, DiffBlockKind } from '../../shared/model';
import type { DocState } from '../types';

export function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) {
    const kb = bytes / 1024;
    return `${kb >= 100 ? kb.toFixed(0) : kb.toFixed(1)} KB`;
  }
  const mb = bytes / (1024 * 1024);
  return `${mb.toFixed(2)} MB`;
}

export function eolLabel(eol: Eol): string {
  if (eol === '\r\n') return 'CRLF';
  if (eol === '\r') return 'CR';
  return 'LF';
}

export function dirname(path: string): string {
  const normalized = path.replace(/\\/g, '/');
  const idx = normalized.lastIndexOf('/');
  if (idx < 0) return '';
  if (idx === 0) return '/';
  return normalized.slice(0, idx);
}

export function basename(path: string): string {
  const parts = path.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] ?? path;
}

export function stripExtension(name: string): string {
  return name.replace(/\.[^./\\]+$/, '') || name;
}

export function sanitizeFileName(name: string): string {
  const cleaned = name
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-')
    .replace(/\s+/g, ' ')
    .replace(/^[.\-\s]+|[.\-\s]+$/g, '')
    .trim();
  return (cleaned || 'diffcompare').slice(0, 96);
}

export function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

export function formatRelativeTime(timestamp: number, now: number = Date.now()): string {
  if (!Number.isFinite(timestamp)) return '';
  const diff = Math.max(0, now - timestamp);
  const minute = 60_000;
  const hour = 60 * minute;
  const day = 24 * hour;
  if (diff < minute) return '刚刚';
  if (diff < hour) return `${Math.floor(diff / minute)} 分钟前`;
  if (diff < day) return `${Math.floor(diff / hour)} 小时前`;
  if (diff < 2 * day) return '昨天';
  if (diff < 7 * day) return `${Math.floor(diff / day)} 天前`;
  const date = new Date(timestamp);
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function formatAbsoluteTime(timestamp: number): string {
  if (!Number.isFinite(timestamp)) return '';
  const d = new Date(timestamp);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

export function sideLabel(side: Side): string {
  return side === 'left' ? '左侧' : '右侧';
}

export function blockKindLabel(kind: DiffBlockKind): string {
  switch (kind) {
    case 'modify':
      return '修改';
    case 'delete':
      return '删除';
    case 'insert':
      return '新增';
    case 'eof':
      return '换行';
    default:
      return '差异';
  }
}

/** Visual family used for overview marks and badges. */
export function blockTone(kind: DiffBlockKind): 'modify' | 'delete' | 'insert' | 'eof' {
  return kind;
}

export function lineRangeLabel(start: number | null, count: number): string {
  if (start == null || count <= 0) return '—';
  const end = start + count - 1;
  return count === 1 ? `L${start}` : `L${start}–${end}`;
}

export function blockRangeLabel(block: DiffBlock): string {
  switch (block.kind) {
    case 'modify':
      return `${lineRangeLabel(block.leftLineStart, block.leftCount)} ↔ ${lineRangeLabel(
        block.rightLineStart,
        block.rightCount,
      )}`;
    case 'delete':
      return lineRangeLabel(block.leftLineStart, block.leftCount);
    case 'insert':
      return lineRangeLabel(block.rightLineStart, block.rightCount);
    case 'eof':
      return '文件末尾';
    default:
      return '—';
  }
}

export function isDirty(doc: DocState): boolean {
  return doc.savedText === null || doc.text !== doc.savedText;
}

export function byteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

export function errorMessage(err: unknown): string {
  if (err instanceof Error && err.message) return err.message;
  if (typeof err === 'string' && err) return err;
  if (err && typeof err === 'object' && 'message' in err) {
    const message = (err as { message?: unknown }).message;
    if (typeof message === 'string' && message) return message;
  }
  return '未知错误';
}

export function docSourceLabel(doc: DocState, electron: boolean): string {
  if (doc.origin === 'paste') return '粘贴的文本 · 尚未保存';
  if (doc.path) return doc.path;
  return electron ? '尚未保存到磁盘' : '本地文件 · 浏览器预览';
}
