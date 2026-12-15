/**
 * Pure Node text-encoding helpers used by the Electron main process.
 *
 * This module deliberately has no dependency on Electron so it can be unit
 * tested in plain Node (see tests/unit/encoding.test.ts). It is responsible
 * for:
 *
 *  - detecting BOMs, UTF-8, UTF-16 (with or without a BOM when the shape is
 *    unambiguous) and legacy encodings such as GB18030 / GBK / Big5 via
 *    jschardet + iconv-lite;
 *  - rejecting binary files and files larger than MAX_FILE_SIZE with friendly
 *    Chinese error messages;
 *  - detecting and normalizing line endings (LF / CRLF / CR, mixed -> dominant);
 *  - encoding LF-normalized text back into the original encoding, BOM and EOL
 *    so saving round-trips a file without surprising the user.
 */

import iconv from 'iconv-lite';
import jschardet from 'jschardet';
import type { Eol } from '../src/shared/contracts';
import { MAX_FILE_SIZE } from '../src/shared/contracts';

/* -------------------------------------------------------------------------- */
/* Types                                                                      */
/* -------------------------------------------------------------------------- */

export type EncodingErrorCode = 'TOO_LARGE' | 'BINARY' | 'UNKNOWN';

export interface EncodingErrorLike {
  code: EncodingErrorCode;
  message: string;
}

export class EncodingError extends Error implements EncodingErrorLike {
  readonly code: EncodingErrorCode;

  constructor(code: EncodingErrorCode, message: string) {
    super(message);
    this.name = 'EncodingError';
    this.code = code;
  }
}

export interface EncodingInfo {
  /** Canonical iconv-lite encoding id, e.g. "utf8" or "gb18030". */
  id: string;
  /** Human readable name, e.g. "UTF-8" or "GB18030". */
  name: string;
  /** Accepted aliases when resolving a requested encoding id. */
  aliases?: readonly string[];
}

export interface DecodeOptions {
  /** File name used in error messages. */
  fileName?: string;
  /** Maximum accepted byte size. Defaults to MAX_FILE_SIZE (10 MB). */
  maxFileSize?: number;
  /** Known size on disk, when it differs from the buffer length. */
  fileSize?: number;
}

export interface DecodedText {
  /** Decoded text with all line endings normalized to LF. */
  text: string;
  /** Dominant original line ending. */
  eol: Eol;
  /** True when the file mixed LF, CRLF and/or CR. */
  eolMixed: boolean;
  /** Human readable encoding name, e.g. "GB18030". */
  encoding: string;
  /** Canonical iconv-lite encoding id, e.g. "gb18030". */
  encodingId: string;
  /** Whether the original file started with a Unicode BOM. */
  bom: boolean;
  /** Byte size of the original buffer. */
  size: number;
}

export interface EolDetection {
  eol: Eol;
  mixed: boolean;
  counts: { lf: number; crlf: number; cr: number };
}

export interface EncodeOptions {
  /** Encoding id (canonical id or alias), e.g. "utf8" / "gb18030". */
  encodingId: string;
  /** Prepend a Unicode BOM (UTF-8 / UTF-16 only). */
  bom?: boolean;
  /** Target line ending; LF is used when omitted. */
  eol?: Eol;
}

/* -------------------------------------------------------------------------- */
/* Encoding registry                                                          */
/* -------------------------------------------------------------------------- */

export const SUPPORTED_ENCODINGS: readonly EncodingInfo[] = [
  { id: 'utf8', name: 'UTF-8', aliases: ['utf-8', 'utf8', 'utf8-bom'] },
  { id: 'utf16le', name: 'UTF-16 LE', aliases: ['utf-16le', 'utf16le', 'utf-16-le', 'ucs2', 'ucs-2'] },
  { id: 'utf16be', name: 'UTF-16 BE', aliases: ['utf-16be', 'utf16be', 'utf-16-be'] },
  {
    id: 'gb18030',
    name: 'GB18030',
    aliases: ['gb18030', 'gbk', 'gb2312', 'gb-2312', 'cp936', 'windows-936'],
  },
  { id: 'big5', name: 'Big5', aliases: ['big5', 'big5-hkscs', 'cp950'] },
  {
    id: 'shift_jis',
    name: 'Shift_JIS',
    aliases: ['shift_jis', 'shift-jis', 'sjis', 'cp932', 'windows-31j'],
  },
  { id: 'euc-jp', name: 'EUC-JP', aliases: ['euc-jp', 'eucjp'] },
  { id: 'euc-kr', name: 'EUC-KR', aliases: ['euc-kr', 'euckr', 'cp949'] },
  { id: 'windows-1252', name: 'Windows-1252', aliases: ['windows-1252', 'win1252', 'cp1252'] },
  { id: 'iso-8859-1', name: 'ISO-8859-1', aliases: ['iso-8859-1', 'iso8859-1', 'latin1', 'latin-1'] },
  { id: 'windows-1251', name: 'Windows-1251', aliases: ['windows-1251', 'win1251', 'cp1251'] },
  { id: 'iso-8859-2', name: 'ISO-8859-2', aliases: ['iso-8859-2', 'iso8859-2'] },
  { id: 'koi8-r', name: 'KOI8-R', aliases: ['koi8-r', 'koi8r'] },
  { id: 'maccyrillic', name: 'MacCyrillic', aliases: ['maccyrillic', 'mac-cyrillic'] },
];

const ALIAS_TO_ENCODING = new Map<string, EncodingInfo>();
for (const info of SUPPORTED_ENCODINGS) {
  ALIAS_TO_ENCODING.set(info.id, info);
  for (const alias of info.aliases ?? []) ALIAS_TO_ENCODING.set(alias, info);
}

function normalizeEncodingKey(input: string): string {
  return input.trim().toLowerCase().replace(/[\s_]+/g, '-');
}

/**
 * Resolve any accepted encoding id / alias to its canonical iconv-lite id.
 * Returns null when the encoding is not supported.
 */
export function resolveEncodingId(input: string | null | undefined): string | null {
  if (typeof input !== 'string') return null;
  const raw = input.trim();
  if (!raw) return null;
  const key = normalizeEncodingKey(raw);
  const known = ALIAS_TO_ENCODING.get(raw.toLowerCase()) ?? ALIAS_TO_ENCODING.get(key);
  if (known) return known.id;
  // Be forgiving: accept any encoding iconv-lite knows, using a canonical key.
  for (const candidate of [raw, key, key.replace(/-/g, '')]) {
    if (candidate && iconv.encodingExists(candidate)) return candidate;
  }
  return null;
}

/** Human readable name for an encoding id / alias. */
export function getEncodingName(input: string | null | undefined): string {
  if (typeof input !== 'string') return 'UTF-8';
  const raw = input.trim();
  const known = ALIAS_TO_ENCODING.get(raw.toLowerCase()) ?? ALIAS_TO_ENCODING.get(normalizeEncodingKey(raw));
  if (known) return known.name;
  const key = normalizeEncodingKey(raw);
  const upper = key.toUpperCase();
  if (upper.startsWith('ISO-')) return upper;
  if (upper.startsWith('WINDOWS-')) return `Windows-${upper.slice('WINDOWS-'.length)}`;
  if (upper.startsWith('CP') && /^CP\d+$/.test(upper)) return `CP${upper.slice(2)}`;
  if (upper === 'KOI8-R') return 'KOI8-R';
  if (upper === 'MACROMAN') return 'MacRoman';
  if (upper === 'MACCYRILLIC') return 'MacCyrillic';
  return raw || 'UTF-8';
}

/* -------------------------------------------------------------------------- */
/* Line endings                                                               */
/* -------------------------------------------------------------------------- */

export function normalizeToLf(text: string): string {
  return text.replace(/\r\n?/g, '\n');
}

/**
 * Detect the dominant line ending. Ties resolve the same way as the browser
 * fallback in src/platform.ts: CRLF first, then CR, then LF.
 */
export function detectEol(text: string): EolDetection {
  let crlf = 0;
  let lf = 0;
  let cr = 0;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code === 13) {
      if (text.charCodeAt(i + 1) === 10) {
        crlf += 1;
        i += 1;
      } else {
        cr += 1;
      }
    } else if (code === 10) {
      lf += 1;
    }
  }
  const mixed = [crlf > 0, lf > 0, cr > 0].filter(Boolean).length > 1;
  let eol: Eol = '\n';
  if (crlf >= lf && crlf >= cr) eol = crlf > 0 ? '\r\n' : '\n';
  else if (cr >= lf) eol = '\r';
  return { eol, mixed, counts: { lf, crlf, cr } };
}

/* -------------------------------------------------------------------------- */
/* Binary heuristics                                                          */
/* -------------------------------------------------------------------------- */

/** Well known binary file signatures (first bytes). */
const BINARY_SIGNATURES: ReadonlyArray<{ name: string; bytes: number[] }> = [
  { name: 'PNG 图片', bytes: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
  { name: 'JPEG 图片', bytes: [0xff, 0xd8, 0xff] },
  { name: 'GIF 图片', bytes: [0x47, 0x49, 0x46, 0x38] },
  { name: 'PDF 文档', bytes: [0x25, 0x50, 0x44, 0x46, 0x2d] },
  { name: 'ZIP 压缩包', bytes: [0x50, 0x4b, 0x03, 0x04] },
  { name: 'ZIP 压缩包', bytes: [0x50, 0x4b, 0x05, 0x06] },
  { name: 'GZIP 压缩包', bytes: [0x1f, 0x8b] },
  { name: 'BZIP2 压缩包', bytes: [0x42, 0x5a, 0x68] },
  { name: 'XZ 压缩包', bytes: [0xfd, 0x37, 0x7a, 0x58, 0x5a, 0x00] },
  { name: '7Z 压缩包', bytes: [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c] },
  { name: 'RAR 压缩包', bytes: [0x52, 0x61, 0x72, 0x21, 0x1a, 0x07] },
  { name: 'Mach-O 可执行文件', bytes: [0xcf, 0xfa, 0xed, 0xfe] },
  { name: 'Mach-O 可执行文件', bytes: [0xce, 0xfa, 0xed, 0xfe] },
  { name: 'Mach-O 可执行文件', bytes: [0xfe, 0xed, 0xfa, 0xcf] },
  { name: 'Mach-O 可执行文件', bytes: [0xfe, 0xed, 0xfa, 0xce] },
  { name: 'ELF 可执行文件', bytes: [0x7f, 0x45, 0x4c, 0x46] },
  { name: 'Windows 可执行文件', bytes: [0x4d, 0x5a] },
  { name: 'SQLite 数据库', bytes: [0x53, 0x51, 0x4c, 0x69, 0x74, 0x65, 0x20, 0x66, 0x6f, 0x72, 0x6d, 0x61, 0x74, 0x20, 0x33, 0x00] },
  { name: 'WebP 图片', bytes: [0x52, 0x49, 0x46, 0x46] }, // extra check below for WEBP
  { name: 'ICO 图标', bytes: [0x00, 0x00, 0x01, 0x00] },
  { name: 'WOFF 字体', bytes: [0x77, 0x4f, 0x46, 0x46] },
  { name: 'WOFF2 字体', bytes: [0x77, 0x4f, 0x46, 0x32] },
];

function startsWithBytes(bytes: Uint8Array, signature: readonly number[]): boolean {
  if (bytes.length < signature.length) return false;
  for (let i = 0; i < signature.length; i += 1) {
    if (bytes[i] !== signature[i]) return false;
  }
  return true;
}

function isControlCode(code: number): boolean {
  // Allow TAB, LF, FF, CR (plus BEL/BS are rare but harmless at low counts).
  if (code === 0x09 || code === 0x0a || code === 0x0c || code === 0x0d) return false;
  return code < 0x20 || code === 0x7f;
}

function isBinarySignature(bytes: Uint8Array): string | null {
  for (const sig of BINARY_SIGNATURES) {
    if (!startsWithBytes(bytes, sig.bytes)) continue;
    if (sig.name === 'WebP 图片') {
      // RIFF....WEBP
      if (bytes.length >= 12 && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) {
        return sig.name;
      }
      continue;
    }
    return sig.name;
  }
  return null;
}

/** Raw byte-level binary check for content that is not UTF-16/UTF-32. */
export function isLikelyBinary(bytes: Uint8Array): boolean {
  if (bytes.length === 0) return false;
  if (isBinarySignature(bytes)) return true;
  let controls = 0;
  const limit = Math.min(bytes.length, 512 * 1024);
  for (let i = 0; i < limit; i += 1) {
    const b = bytes[i];
    if (b === 0x00) return true;
    if (isControlCode(b)) controls += 1;
  }
  // A few ESC characters in a log file are fine; a binary stream is not.
  return controls > 8 && controls / limit > 0.02;
}

/** Text-level binary check applied after decoding (also catches UTF-16 binaries). */
function isBinaryText(text: string): boolean {
  if (text.length === 0) return false;
  let controls = 0;
  const limit = Math.min(text.length, 512 * 1024);
  for (let i = 0; i < limit; i += 1) {
    const code = text.charCodeAt(i);
    if (code === 0x00) return true;
    if (isControlCode(code)) controls += 1;
  }
  return controls > 8 && controls / limit > 0.02;
}

function hasReplacementChar(text: string): boolean {
  return text.includes('\uFFFD');
}

/* -------------------------------------------------------------------------- */
/* BOM / UTF-16 detection                                                     */
/* -------------------------------------------------------------------------- */

interface BomInfo {
  encodingId: string;
  name: string;
  length: number;
}

function detectBom(bytes: Uint8Array): BomInfo | null {
  // UTF-32 BOMs must be checked before UTF-16 LE (FF FE 00 00).
  if (startsWithBytes(bytes, [0xff, 0xfe, 0x00, 0x00])) {
    return { encodingId: 'utf32le', name: 'UTF-32 LE', length: 4 };
  }
  if (startsWithBytes(bytes, [0x00, 0x00, 0xfe, 0xff])) {
    return { encodingId: 'utf32be', name: 'UTF-32 BE', length: 4 };
  }
  if (startsWithBytes(bytes, [0xef, 0xbb, 0xbf])) {
    return { encodingId: 'utf8', name: 'UTF-8', length: 3 };
  }
  if (startsWithBytes(bytes, [0xff, 0xfe])) {
    return { encodingId: 'utf16le', name: 'UTF-16 LE', length: 2 };
  }
  if (startsWithBytes(bytes, [0xfe, 0xff])) {
    return { encodingId: 'utf16be', name: 'UTF-16 BE', length: 2 };
  }
  return null;
}

/**
 * Guess UTF-16 without a BOM from the NUL-byte pattern. Reliable for
 * ASCII-heavy content (which is the common case for BOM-less UTF-16).
 */
function guessUtf16FromNulls(bytes: Uint8Array): 'utf16le' | 'utf16be' | null {
  const evenLength = bytes.length - (bytes.length % 2);
  if (evenLength < 4) return null;
  const sampleLength = Math.min(evenLength, 8192);
  let evenZeros = 0;
  let oddZeros = 0;
  let pairs = 0;
  for (let i = 0; i < sampleLength; i += 2) {
    if (bytes[i] === 0) evenZeros += 1;
    if (bytes[i + 1] === 0) oddZeros += 1;
    pairs += 1;
  }
  if (pairs === 0) return null;
  if (oddZeros / pairs >= 0.3 && evenZeros / pairs <= 0.05) return 'utf16le';
  if (evenZeros / pairs >= 0.3 && oddZeros / pairs <= 0.05) return 'utf16be';
  return null;
}

/* -------------------------------------------------------------------------- */
/* jschardet mapping                                                          */
/* -------------------------------------------------------------------------- */

const CJK_ENCODING_IDS = new Set(['gb18030', 'big5', 'shift_jis', 'euc-jp', 'euc-kr']);
const MIN_CONFIDENCE_GENERIC = 0.12;
const MIN_CONFIDENCE_UTF16 = 0.5;

function mapJschardetEncoding(raw: string | null | undefined): { id: string; name: string } | null {
  if (typeof raw !== 'string') return null;
  const key = normalizeEncodingKey(raw);
  if (!key) return null;

  const special: Record<string, string> = {
    'utf-8': 'utf8',
    utf8: 'utf8',
    'utf-8-sig': 'utf8',
    ascii: 'utf8',
    'utf-16-le': 'utf16le',
    'utf-16le': 'utf16le',
    'utf-16-be': 'utf16be',
    'utf-16be': 'utf16be',
    'utf-16': 'utf16le',
    'gb18030': 'gb18030',
    gbk: 'gb18030',
    gb2312: 'gb18030',
    'gb-2312': 'gb18030',
    'hz-gb-2312': 'gb18030',
    big5: 'big5',
    'big5-hkscs': 'big5',
    cp950: 'big5',
    cp932: 'shift_jis',
    'shift-jis': 'shift_jis',
    shift_jis: 'shift_jis',
    sjis: 'shift_jis',
    'windows-31j': 'shift_jis',
    'euc-jp': 'euc-jp',
    eucjp: 'euc-jp',
    cp949: 'euc-kr',
    'euc-kr': 'euc-kr',
    euckr: 'euc-kr',
    'windows-1252': 'windows-1252',
    win1252: 'windows-1252',
    cp1252: 'windows-1252',
    'windows-1251': 'windows-1251',
    win1251: 'windows-1251',
    cp1251: 'windows-1251',
    'iso-8859-1': 'iso-8859-1',
    'iso8859-1': 'iso-8859-1',
    latin1: 'iso-8859-1',
    'latin-1': 'iso-8859-1',
    'koi8-r': 'koi8-r',
    koi8r: 'koi8-r',
    maccyrillic: 'maccyrillic',
    'mac-cyrillic': 'maccyrillic',
  };

  const mappedId = special[key];
  if (mappedId) return { id: mappedId, name: getEncodingName(mappedId) };

  // Any other encoding iconv-lite knows (Windows-1250/1253/..., ISO-8859-5, ...).
  for (const candidate of [key, key.replace(/-/g, ''), key.replace(/-/g, '_')]) {
    if (candidate && iconv.encodingExists(candidate)) {
      return { id: candidate, name: getEncodingName(candidate) };
    }
  }
  return null;
}

interface JschardetResult {
  encoding?: string | null;
  confidence?: number;
}

function detectWithJschardet(bytes: Uint8Array): JschardetResult {
  try {
    const sample = bytes.length > 128 * 1024 ? bytes.subarray(0, 128 * 1024) : bytes;
    const result = jschardet.detect(Buffer.from(sample)) as JschardetResult | null;
    return result ?? {};
  } catch {
    return {};
  }
}

function pickJschardetCandidate(det: JschardetResult): { id: string; name: string } | null {
  const mapped = mapJschardetEncoding(det.encoding);
  if (!mapped) return null;
  if (mapped.id === 'utf8') return null; // strict UTF-8 already failed
  const confidence = typeof det.confidence === 'number' ? det.confidence : 0;
  if (mapped.id === 'utf16le' || mapped.id === 'utf16be') {
    return confidence >= MIN_CONFIDENCE_UTF16 ? mapped : null;
  }
  if (CJK_ENCODING_IDS.has(mapped.id)) return mapped;
  return confidence >= MIN_CONFIDENCE_GENERIC ? mapped : null;
}

/* -------------------------------------------------------------------------- */
/* Decoding                                                                   */
/* -------------------------------------------------------------------------- */

function fileLabel(fileName: string | undefined): string {
  const name = fileName?.trim();
  return name ? `文件「${name}」` : '该文件';
}

/** Format a byte count for user-facing messages (e.g. "12.5 MB"). */
export function formatByteSize(bytes: number): string {
  const KB = 1024;
  const MB = KB * 1024;
  if (bytes >= MB) {
    const value = (bytes / MB).toFixed(1).replace(/\.0$/, '');
    return `${value} MB`;
  }
  if (bytes >= KB) {
    const value = (bytes / KB).toFixed(1).replace(/\.0$/, '');
    return `${value} KB`;
  }
  return `${bytes} B`;
}

/** Whether an encoding can carry a Unicode BOM (and therefore round-trips one). */
export function encodingSupportsBom(encodingId: string | null | undefined): boolean {
  const id = resolveEncodingId(encodingId);
  return id === 'utf8' || id === 'utf16le' || id === 'utf16be';
}

function decodeStrictUtf8(payload: Uint8Array): string | null {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(payload);
  } catch {
    return null;
  }
}

function decodeWithEncoding(payload: Uint8Array, encodingId: string): string {
  if (encodingId === 'utf8') {
    const strict = decodeStrictUtf8(payload);
    if (strict !== null) return strict;
    throw new EncodingError('UNKNOWN', '内容不是有效的 UTF-8 文本。');
  }
  return iconv.decode(Buffer.from(payload), encodingId);
}

/** Remove a leading U+FEFF that survived byte-level BOM stripping. */
function stripLeadingBomChar(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

function buildResult(
  rawText: string,
  encodingId: string,
  encodingName: string,
  bom: boolean,
  size: number,
): DecodedText {
  const noBom = stripLeadingBomChar(rawText);
  // Detect the dominant EOL before normalizing; the normalized text is LF-only.
  const { eol, mixed } = detectEol(noBom);
  const normalized = normalizeToLf(noBom);
  return {
    text: normalized,
    eol,
    eolMixed: mixed,
    encoding: encodingName,
    encodingId,
    bom,
    size,
  };
}

function tryCandidate(
  payload: Uint8Array,
  encodingId: string,
): { text: string; clean: boolean } {
  try {
    const rawText = decodeWithEncoding(payload, encodingId);
    const text = stripLeadingBomChar(rawText);
    const clean = !isBinaryText(text) && !hasReplacementChar(text);
    return { text, clean };
  } catch {
    return { text: '', clean: false };
  }
}

function decodeUnicodeWithBom(payload: Uint8Array, bom: BomInfo, label: string, size: number): DecodedText {
  let rawText: string;
  if (bom.encodingId === 'utf8') {
    const strict = decodeStrictUtf8(payload);
    if (strict === null) {
      if (isLikelyBinary(payload) || isBinaryText(iconv.decode(Buffer.from(payload), 'utf8'))) {
        throw new EncodingError('BINARY', `${label}包含二进制内容，无法作为文本对比。`);
      }
      throw new EncodingError('UNKNOWN', `${label}带有 UTF-8 BOM，但内容不是有效的 UTF-8 文本。`);
    }
    rawText = strict;
  } else {
    rawText = iconv.decode(Buffer.from(payload), bom.encodingId);
  }
  if (isBinaryText(rawText)) {
    throw new EncodingError('BINARY', `${label}包含二进制内容，无法作为文本对比。`);
  }
  return buildResult(rawText, bom.encodingId, bom.name, true, size);
}

function decodeUtf16WithoutBom(payload: Uint8Array, encodingId: 'utf16le' | 'utf16be', label: string, size: number): DecodedText {
  const rawText = iconv.decode(Buffer.from(payload), encodingId);
  if (isBinaryText(rawText)) {
    throw new EncodingError('BINARY', `${label}包含二进制内容，无法作为文本对比。`);
  }
  const name = encodingId === 'utf16le' ? 'UTF-16 LE' : 'UTF-16 BE';
  return buildResult(rawText, encodingId, name, false, size);
}

function binaryError(label: string, detail?: string): EncodingError {
  const suffix = detail ? `（检测到${detail}）` : '';
  return new EncodingError(
    'BINARY',
    `${label}看起来是二进制文件${suffix}，无法作为文本对比。请选择纯文本、代码或配置文件。`,
  );
}

function decodeNonUnicode(payload: Uint8Array, label: string, size: number): DecodedText {
  // 1. Strict UTF-8 wins whenever it decodes cleanly.
  const strictUtf8 = decodeStrictUtf8(payload);
  if (strictUtf8 !== null && !isBinaryText(strictUtf8) && !hasReplacementChar(strictUtf8)) {
    return buildResult(strictUtf8, 'utf8', 'UTF-8', false, size);
  }

  // 2. jschardet for legacy encodings (GB18030, Big5, Shift_JIS, EUC-JP/KR, ...).
  const detection = detectWithJschardet(payload);
  const candidate = pickJschardetCandidate(detection);
  if (candidate) {
    const attempt = tryCandidate(payload, candidate.id);
    if (attempt.clean) {
      return buildResult(attempt.text, candidate.id, candidate.name, false, size);
    }
  }

  // 3. Chinese-first fallback: GB18030 (superset of GBK / GB2312) when the
  //    decoded text is clean, otherwise Windows-1252 for legacy Latin text.
  const gbAttempt = tryCandidate(payload, 'gb18030');
  if (gbAttempt.clean) {
    return buildResult(gbAttempt.text, 'gb18030', 'GB18030', false, size);
  }
  const latinAttempt = tryCandidate(payload, 'windows-1252');
  if (latinAttempt.clean) {
    return buildResult(latinAttempt.text, 'windows-1252', 'Windows-1252', false, size);
  }

  throw binaryError(label);
}

/**
 * Decode a file buffer into LF-normalized text plus metadata.
 * Throws an {@link EncodingError} with a friendly Chinese message for
 * oversized, binary or undecodable files.
 */
export function decodeBuffer(buffer: Uint8Array | Buffer, options: DecodeOptions = {}): DecodedText {
  const bytes = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  const label = fileLabel(options.fileName);
  const maxFileSize = options.maxFileSize ?? MAX_FILE_SIZE;
  const effectiveSize = Math.max(options.fileSize ?? bytes.length, bytes.length);
  if (effectiveSize > maxFileSize) {
    throw new EncodingError(
      'TOO_LARGE',
      `${label}大小为 ${formatByteSize(effectiveSize)}，超过 ${formatByteSize(maxFileSize)} 的文本对比上限。请拆分文件或改用更小的文件。`,
    );
  }
  const size = bytes.length;
  if (size === 0) {
    return {
      text: '',
      eol: '\n',
      eolMixed: false,
      encoding: 'UTF-8',
      encodingId: 'utf8',
      bom: false,
      size: 0,
    };
  }

  // 1. Byte order marks always win.
  const bom = detectBom(bytes);
  if (bom) {
    if (bom.encodingId === 'utf32le' || bom.encodingId === 'utf32be') {
      throw new EncodingError(
        'UNKNOWN',
        `${label}使用 ${bom.name} 编码，暂不支持该编码。请转换为 UTF-8 或 UTF-16 后重试。`,
      );
    }
    return decodeUnicodeWithBom(bytes.subarray(bom.length), bom, label, size);
  }

  // 2. BOM-less UTF-16 (ASCII-heavy content leaves an unmistakable NUL pattern).
  const guessedUtf16 = guessUtf16FromNulls(bytes);
  if (guessedUtf16) {
    return decodeUtf16WithoutBom(bytes, guessedUtf16, label, size);
  }

  // 3. Raw binary check before any legacy decoding.
  const signature = isBinarySignature(bytes);
  if (signature) throw binaryError(label, signature);
  if (isLikelyBinary(bytes)) throw binaryError(label);

  // 4. jschardet-detected BOM-less UTF-16 (e.g. ASCII-heavy content).
  const detection = detectWithJschardet(bytes);
  if (detection.encoding) {
    const mapped = mapJschardetEncoding(detection.encoding);
    const confidence = typeof detection.confidence === 'number' ? detection.confidence : 0;
    if (
      mapped &&
      (mapped.id === 'utf16le' || mapped.id === 'utf16be') &&
      confidence >= MIN_CONFIDENCE_UTF16
    ) {
      return decodeUtf16WithoutBom(bytes, mapped.id, label, size);
    }
  }

  // 5. UTF-8 / legacy encodings.
  return decodeNonUnicode(bytes, label, size);
}

/* -------------------------------------------------------------------------- */
/* Encoding                                                                   */
/* -------------------------------------------------------------------------- */

const BOM_BYTES: Record<string, Buffer> = {
  utf8: Buffer.from([0xef, 0xbb, 0xbf]),
  utf16le: Buffer.from([0xff, 0xfe]),
  utf16be: Buffer.from([0xfe, 0xff]),
};

function normalizeEolOption(eol: string | null | undefined): Eol {
  if (eol === '\r\n' || eol === '\r') return eol;
  return '\n';
}

/**
 * Encode LF-normalized text back into bytes using the requested encoding,
 * BOM and line ending. Inverse of {@link decodeBuffer} for the encodings the
 * app writes back (UTF-8, UTF-16 LE/BE, GB18030, Big5, Shift_JIS, ...).
 */
export function encodeText(text: string, options: EncodeOptions): Buffer {
  const encodingId = resolveEncodingId(options.encodingId);
  if (!encodingId) {
    throw new EncodingError(
      'UNKNOWN',
      `不支持的保存编码「${options.encodingId || '未知'}」。请改用 UTF-8 或其他受支持的编码。`,
    );
  }
  const eol = normalizeEolOption(options.eol);
  const lfText = normalizeToLf(typeof text === 'string' ? text : '');
  const withEol = eol === '\n' ? lfText : lfText.replace(/\n/g, eol);

  let body: Buffer;
  if (encodingId === 'utf8') {
    body = Buffer.from(withEol, 'utf8');
  } else {
    body = iconv.encode(withEol, encodingId);
  }

  const bomBytes = options.bom ? BOM_BYTES[encodingId] : undefined;
  return bomBytes ? Buffer.concat([bomBytes, body]) : body;
}

/** Default EOL if a caller passes something unexpected. */
export function safeEol(eol: string | null | undefined): Eol {
  return normalizeEolOption(eol);
}
