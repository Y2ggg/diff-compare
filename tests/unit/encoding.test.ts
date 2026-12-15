/**
 * Unit tests for the pure Node encoding layer used by the Electron main
 * process (electron/encoding.ts): BOM / UTF-8 / UTF-16 / GB18030 detection,
 * binary + size guards, EOL detection and lossless write-back.
 */

import { describe, expect, it } from 'vitest';
import iconv from 'iconv-lite';
import {
  EncodingError,
  decodeBuffer,
  detectEol,
  encodeText,
  getEncodingName,
  isLikelyBinary,
  normalizeToLf,
  resolveEncodingId,
} from '../../electron/encoding';
import { MAX_FILE_SIZE } from '../../src/shared/contracts';

function expectEncodingError(fn: () => unknown): EncodingError {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(EncodingError);
    return error as EncodingError;
  }
  throw new Error('Expected an EncodingError to be thrown');
}

const UTF8_BOM = Buffer.from([0xef, 0xbb, 0xbf]);
const UTF16LE_BOM = Buffer.from([0xff, 0xfe]);
const UTF16BE_BOM = Buffer.from([0xfe, 0xff]);

function utf16leWithoutBom(text: string): Buffer {
  return Buffer.concat([iconv.encode(text, 'utf16le')]);
}

function utf16beWithoutBom(text: string): Buffer {
  return iconv.encode(text, 'utf16be');
}

describe('EOL detection and normalization', () => {
  it('detects LF, CRLF and CR', () => {
    expect(detectEol('a\nb\nc')).toMatchObject({ eol: '\n', mixed: false });
    expect(detectEol('a\r\nb\r\nc')).toMatchObject({ eol: '\r\n', mixed: false });
    expect(detectEol('a\rb\rc')).toMatchObject({ eol: '\r', mixed: false });
    expect(detectEol('single line')).toMatchObject({ eol: '\n', mixed: false });
  });

  it('picks the dominant EOL when line endings are mixed', () => {
    const crlfDominant = detectEol('a\r\nb\nc\r\nd\r\ne');
    expect(crlfDominant.eol).toBe('\r\n');
    expect(crlfDominant.mixed).toBe(true);
    expect(crlfDominant.counts).toEqual({ lf: 1, crlf: 3, cr: 0 });

    const lfDominant = detectEol('a\r\nb\nc\nd');
    expect(lfDominant.eol).toBe('\n');
    expect(lfDominant.mixed).toBe(true);

    const crDominant = detectEol('a\rb\rc\nd');
    expect(crDominant.eol).toBe('\r');
    expect(crDominant.mixed).toBe(true);
  });

  it('matches the browser fallback tie-breaking rules (CRLF > CR > LF)', () => {
    expect(detectEol('a\r\nb\n').eol).toBe('\r\n');
    expect(detectEol('a\rb\n').eol).toBe('\r');
  });

  it('normalizes CRLF and CR to LF', () => {
    expect(normalizeToLf('a\r\nb\rc\nd')).toBe('a\nb\nc\nd');
    expect(normalizeToLf('a\r\r\nb')).toBe('a\n\nb');
  });
});

describe('UTF-8 decoding', () => {
  it('decodes plain UTF-8 and preserves a trailing newline', () => {
    const raw = Buffer.from('第一行\n第二行\n', 'utf8');
    const decoded = decodeBuffer(raw, { fileName: 'notes.txt' });
    expect(decoded).toMatchObject({
      text: '第一行\n第二行\n',
      eol: '\n',
      eolMixed: false,
      encoding: 'UTF-8',
      encodingId: 'utf8',
      bom: false,
      size: raw.length,
    });
  });

  it('strips a UTF-8 BOM and reports it', () => {
    const raw = Buffer.concat([UTF8_BOM, Buffer.from('hello\r\nworld\r\n', 'utf8')]);
    const decoded = decodeBuffer(raw, { fileName: 'bom.txt' });
    expect(decoded.bom).toBe(true);
    expect(decoded.encoding).toBe('UTF-8');
    expect(decoded.encodingId).toBe('utf8');
    expect(decoded.text).toBe('hello\nworld\n');
    expect(decoded.eol).toBe('\r\n');
    expect(decoded.size).toBe(raw.length);
    expect(decoded.text.charCodeAt(0)).not.toBe(0xfeff);
  });

  it('round-trips UTF-8 + BOM + CRLF byte-for-byte', () => {
    const raw = Buffer.concat([UTF8_BOM, Buffer.from('甲乙丙\r\n丁戊己\r\n', 'utf8')]);
    const decoded = decodeBuffer(raw);
    const encoded = encodeText(decoded.text, {
      encodingId: decoded.encodingId,
      bom: decoded.bom,
      eol: decoded.eol,
    });
    expect(encoded.equals(raw)).toBe(true);
  });

  it('handles an empty file as clean UTF-8 with LF', () => {
    const decoded = decodeBuffer(Buffer.alloc(0), { fileName: 'empty.txt' });
    expect(decoded).toEqual({
      text: '',
      eol: '\n',
      eolMixed: false,
      encoding: 'UTF-8',
      encodingId: 'utf8',
      bom: false,
      size: 0,
    });
  });

  it('handles files without a trailing newline', () => {
    const decoded = decodeBuffer(Buffer.from('a\nb', 'utf8'));
    expect(decoded.text).toBe('a\nb');
    expect(encodeText(decoded.text, decoded)).toEqual(Buffer.from('a\nb', 'utf8'));
  });
});

describe('UTF-16 decoding', () => {
  it('decodes UTF-16 LE with BOM and round-trips', () => {
    const source = 'Hello 世界\r\n第二行\r\n';
    const raw = Buffer.concat([UTF16LE_BOM, iconv.encode(source, 'utf16le')]);
    const decoded = decodeBuffer(raw, { fileName: 'le.txt' });
    expect(decoded).toMatchObject({
      text: 'Hello 世界\n第二行\n',
      eol: '\r\n',
      encoding: 'UTF-16 LE',
      encodingId: 'utf16le',
      bom: true,
    });
    const encoded = encodeText(decoded.text, {
      encodingId: decoded.encodingId,
      bom: decoded.bom,
      eol: decoded.eol,
    });
    expect(encoded.equals(raw)).toBe(true);
  });

  it('decodes UTF-16 BE with BOM and round-trips', () => {
    const source = 'Hello 世界\nSecond line\n';
    const raw = Buffer.concat([UTF16BE_BOM, iconv.encode(source, 'utf16be')]);
    const decoded = decodeBuffer(raw, { fileName: 'be.txt' });
    expect(decoded).toMatchObject({
      text: source,
      eol: '\n',
      encoding: 'UTF-16 BE',
      encodingId: 'utf16be',
      bom: true,
    });
    const encoded = encodeText(decoded.text, {
      encodingId: decoded.encodingId,
      bom: decoded.bom,
      eol: decoded.eol,
    });
    expect(encoded.equals(raw)).toBe(true);
  });

  it('detects BOM-less ASCII-heavy UTF-16 LE and BE by NUL pattern', () => {
    const source = 'Hello, DiffCompare!\r\nSecond line here\r\n';
    const leRaw = utf16leWithoutBom(source);
    const le = decodeBuffer(leRaw, { fileName: 'nobom-le.txt' });
    expect(le).toMatchObject({
      text: 'Hello, DiffCompare!\nSecond line here\n',
      eol: '\r\n',
      encodingId: 'utf16le',
      encoding: 'UTF-16 LE',
      bom: false,
    });
    expect(encodeText(le.text, { encodingId: le.encodingId, bom: le.bom, eol: le.eol }).equals(leRaw)).toBe(true);

    const beRaw = utf16beWithoutBom(source);
    const be = decodeBuffer(beRaw, { fileName: 'nobom-be.txt' });
    expect(be).toMatchObject({
      text: 'Hello, DiffCompare!\nSecond line here\n',
      eol: '\r\n',
      encodingId: 'utf16be',
      encoding: 'UTF-16 BE',
      bom: false,
    });
    expect(encodeText(be.text, { encodingId: be.encodingId, bom: be.bom, eol: be.eol }).equals(beRaw)).toBe(true);
  });

  it('rejects UTF-32 with a clear message', () => {
    const raw = Buffer.from([0xff, 0xfe, 0x00, 0x00, 0x41, 0x00, 0x00, 0x00]);
    const error = expectEncodingError(() => decodeBuffer(raw, { fileName: 'wide.txt' }));
    expect(error.code).toBe('UNKNOWN');
    expect(error.message).toContain('UTF-32');
    expect(error.message).toContain('wide.txt');
  });
});

describe('Legacy encodings (jschardet + iconv-lite)', () => {
  it('decodes GB18030 / GBK Chinese text and preserves CRLF', () => {
    const source = '你好，世界\r\n第二行：文本对比\r\n';
    const raw = iconv.encode(source, 'gb18030');
    const decoded = decodeBuffer(raw, { fileName: 'gbk.txt' });
    expect(decoded).toMatchObject({
      text: '你好，世界\n第二行：文本对比\n',
      eol: '\r\n',
      encoding: 'GB18030',
      encodingId: 'gb18030',
      bom: false,
    });
    const encoded = encodeText(decoded.text, {
      encodingId: decoded.encodingId,
      bom: decoded.bom,
      eol: decoded.eol,
    });
    expect(encoded.equals(raw)).toBe(true);
  });

  it('handles short GBK content where jschardet confidence is low', () => {
    const raw = iconv.encode('你好', 'gbk');
    const decoded = decodeBuffer(raw);
    expect(decoded.text).toBe('你好');
    expect(decoded.encodingId).toBe('gb18030');
    expect(encodeText(decoded.text, decoded).equals(raw)).toBe(true);
  });

  it('round-trips a 4-byte GB18030 character', () => {
    const source = '中文𠀀测试\n';
    const raw = iconv.encode(source, 'gb18030');
    const decoded = decodeBuffer(raw);
    expect(decoded.text).toBe(source);
    expect(decoded.encodingId).toBe('gb18030');
    expect(encodeText(decoded.text, decoded).equals(raw)).toBe(true);
  });

  it('decodes Big5 traditional Chinese', () => {
    const source = '這是一個繁體中文測試檔案，用於驗證編碼識別。\r\n';
    const raw = iconv.encode(source, 'big5');
    const decoded = decodeBuffer(raw, { fileName: 'big5.txt' });
    expect(decoded.encodingId).toBe('big5');
    expect(decoded.encoding).toBe('Big5');
    expect(decoded.text).toBe(source.replace(/\r\n/g, '\n'));
    expect(encodeText(decoded.text, decoded).equals(raw)).toBe(true);
  });

  it('decodes Shift_JIS Japanese', () => {
    const source = 'これは日本語のテストです。\r\nよろしくお願いします。\r\n';
    const raw = iconv.encode(source, 'cp932');
    const decoded = decodeBuffer(raw, { fileName: 'sjis.txt' });
    expect(decoded.encodingId).toBe('shift_jis');
    expect(decoded.text).toBe(source.replace(/\r\n/g, '\n'));
    expect(encodeText(decoded.text, decoded).equals(raw)).toBe(true);
  });

  it('decodes EUC-JP Japanese', () => {
    const source = 'これは日本語のテストです。\n';
    const raw = iconv.encode(source, 'euc-jp');
    const decoded = decodeBuffer(raw);
    expect(decoded.encodingId).toBe('euc-jp');
    expect(decoded.text).toBe(source);
  });

  it('decodes EUC-KR Korean', () => {
    const source = '안녕하세요 세계\n';
    const raw = iconv.encode(source, 'euc-kr');
    const decoded = decodeBuffer(raw);
    expect(decoded.encodingId).toBe('euc-kr');
    expect(decoded.text).toBe(source);
  });

  it('falls back to Windows-1252 for legacy Latin text with invalid UTF-8', () => {
    const source = 'Café déjà vu — résumé naïve\r\n';
    const raw = iconv.encode(source, 'windows-1252');
    const decoded = decodeBuffer(raw, { fileName: 'latin.txt' });
    expect(decoded.encodingId).toBe('windows-1252');
    expect(decoded.text).toBe('Café déjà vu — résumé naïve\n');
    expect(decoded.eol).toBe('\r\n');
    expect(encodeText(decoded.text, decoded).equals(raw)).toBe(true);
  });
});

describe('Binary detection', () => {
  it('rejects a PNG file with a friendly Chinese message', () => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
    const error = expectEncodingError(() => decodeBuffer(png, { fileName: 'logo.png' }));
    expect(error.code).toBe('BINARY');
    expect(error.message).toContain('logo.png');
    expect(error.message).toContain('二进制');
  });

  it('rejects ZIP archives', () => {
    const zip = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(32, 0x41)]);
    const error = expectEncodingError(() => decodeBuffer(zip, { fileName: 'archive.zip' }));
    expect(error.code).toBe('BINARY');
  });

  it('rejects content containing NUL bytes', () => {
    const raw = Buffer.from('hello\0world');
    const error = expectEncodingError(() => decodeBuffer(raw, { fileName: 'nul.bin' }));
    expect(error.code).toBe('BINARY');
  });

  it('rejects control-character heavy content', () => {
    const raw = Buffer.from(Array.from({ length: 200 }, (_, i) => (i % 5 === 0 ? 0x01 : 0x41)));
    expect(isLikelyBinary(raw)).toBe(true);
    const error = expectEncodingError(() => decodeBuffer(raw, { fileName: 'controls.dat' }));
    expect(error.code).toBe('BINARY');
  });

  it('rejects binary payloads that carry a UTF-16 BOM', () => {
    // Note: the payload must not start with 0x00 0x00, which would make the
    // BOM bytes FF FE 00 00 and be interpreted as a UTF-32 LE BOM.
    const payload = Buffer.from([0x41, 0x00, 0x00, 0x00, 0x42, 0x00]);
    const raw = Buffer.concat([UTF16LE_BOM, payload]);
    const error = expectEncodingError(() => decodeBuffer(raw, { fileName: 'utf16.bin' }));
    expect(error.code).toBe('BINARY');
  });

  it('does not flag ordinary text with a few tabs/newlines as binary', () => {
    expect(isLikelyBinary(Buffer.from('a\tb\r\nc\n', 'utf8'))).toBe(false);
    expect(isLikelyBinary(Buffer.from('第一行\n第二行\n', 'utf8'))).toBe(false);
  });
});

describe('Size limits', () => {
  it('rejects files larger than MAX_FILE_SIZE (10 MB)', () => {
    const big = Buffer.alloc(MAX_FILE_SIZE + 1, 0x61);
    const error = expectEncodingError(() => decodeBuffer(big, { fileName: 'huge.log' }));
    expect(error.code).toBe('TOO_LARGE');
    expect(error.message).toContain('huge.log');
    expect(error.message).toContain('10 MB');
    expect(error.message).toContain('超过');
  });

  it('rejects when the declared file size exceeds the limit even if the buffer is small', () => {
    const error = expectEncodingError(() =>
      decodeBuffer(Buffer.from('small'), { fileName: 'declared.log', fileSize: MAX_FILE_SIZE + 1024 }),
    );
    expect(error.code).toBe('TOO_LARGE');
  });

  it('accepts a file exactly at the 10 MB boundary', () => {
    const exact = Buffer.alloc(MAX_FILE_SIZE, 0x61);
    const decoded = decodeBuffer(exact, { fileName: 'exact.log' });
    expect(decoded.size).toBe(MAX_FILE_SIZE);
    expect(decoded.text.length).toBe(MAX_FILE_SIZE);
    expect(decoded.encoding).toBe('UTF-8');
  });

  it('honours a custom maxFileSize override', () => {
    const error = expectEncodingError(() =>
      decodeBuffer(Buffer.from('abcdef'), { fileName: 'tiny.txt', maxFileSize: 4 }),
    );
    expect(error.code).toBe('TOO_LARGE');
    expect(error.message).toContain('4 B');
  });
});

describe('encodeText', () => {
  it('normalizes LF input to the requested EOL', () => {
    expect(encodeText('a\nb\n', { encodingId: 'utf8', eol: '\r\n' }).toString('utf8')).toBe('a\r\nb\r\n');
    expect(encodeText('a\nb\n', { encodingId: 'utf8', eol: '\r' }).toString('utf8')).toBe('a\rb\r');
    expect(encodeText('a\nb\n', { encodingId: 'utf8', eol: '\n' }).toString('utf8')).toBe('a\nb\n');
    // Already-CRLF text is normalized first, so no doubled CR slips through.
    expect(encodeText('a\r\nb', { encodingId: 'utf8', eol: '\r\n' }).toString('utf8')).toBe('a\r\nb');
  });

  it('adds a UTF-8 BOM only when requested', () => {
    expect(encodeText('hi', { encodingId: 'utf8', bom: true })).toEqual(Buffer.from([0xef, 0xbb, 0xbf, 0x68, 0x69]));
    expect(encodeText('hi', { encodingId: 'utf8', bom: false })).toEqual(Buffer.from('hi', 'utf8'));
  });

  it('adds UTF-16 BOMs for LE and BE', () => {
    expect(encodeText('A', { encodingId: 'utf16le', bom: true })).toEqual(Buffer.from([0xff, 0xfe, 0x41, 0x00]));
    expect(encodeText('A', { encodingId: 'utf16be', bom: true })).toEqual(Buffer.from([0xfe, 0xff, 0x00, 0x41]));
    expect(encodeText('A', { encodingId: 'utf16le', bom: false })).toEqual(Buffer.from([0x41, 0x00]));
  });

  it('does not add a BOM to non-Unicode encodings', () => {
    const encoded = encodeText('你好', { encodingId: 'gb18030', bom: true });
    expect(encoded.equals(iconv.encode('你好', 'gb18030'))).toBe(true);
  });

  it('accepts aliases such as GBK and UTF-16LE', () => {
    expect(encodeText('你好', { encodingId: 'GBK' }).equals(iconv.encode('你好', 'gbk'))).toBe(true);
    expect(encodeText('A', { encodingId: 'UTF-16LE', bom: true })).toEqual(Buffer.from([0xff, 0xfe, 0x41, 0x00]));
    expect(encodeText('A', { encodingId: 'utf-8' })).toEqual(Buffer.from('A', 'utf8'));
  });

  it('throws a friendly error for an unsupported encoding', () => {
    const error = expectEncodingError(() => encodeText('x', { encodingId: 'definitely-not-an-encoding' }));
    expect(error.code).toBe('UNKNOWN');
    expect(error.message).toContain('不支持');
  });

  it('round-trips full documents across encodings, BOMs and EOLs', () => {
    const cases: Array<{ encodingId: string; bom: boolean; eol: '\n' | '\r\n' | '\r' }> = [
      { encodingId: 'utf8', bom: false, eol: '\n' },
      { encodingId: 'utf8', bom: true, eol: '\r\n' },
      { encodingId: 'utf8', bom: true, eol: '\r' },
      { encodingId: 'utf16le', bom: true, eol: '\r\n' },
      { encodingId: 'utf16be', bom: true, eol: '\n' },
      { encodingId: 'utf16le', bom: false, eol: '\n' },
      { encodingId: 'gb18030', bom: false, eol: '\r\n' },
      { encodingId: 'big5', bom: false, eol: '\r' },
    ];
    const samples: Record<string, string> = {
      utf8: 'Line one\n中文行\n\nLast line\n',
      utf16le: 'Hello 世界\nSecond line\n',
      utf16be: 'Hello 世界\nSecond line\n',
      gb18030: '你好，世界\n第二行：文本对比\n',
      big5: '繁體中文測試\n第二行\n',
    };
    for (const testCase of cases) {
      const text = samples[testCase.encodingId];
      const bytes = encodeText(text, testCase);
      const decoded = decodeBuffer(bytes, { fileName: 'roundtrip.txt' });
      expect(decoded.encodingId).toBe(testCase.encodingId);
      expect(decoded.bom).toBe(testCase.bom);
      expect(decoded.eol).toBe(testCase.eol);
      expect(decoded.text).toBe(text);
      // Re-encoding the decoded document must reproduce the exact bytes.
      const again = encodeText(decoded.text, {
        encodingId: decoded.encodingId,
        bom: decoded.bom,
        eol: decoded.eol,
      });
      expect(again.equals(bytes)).toBe(true);
    }
  });
});

describe('Encoding helpers', () => {
  it('resolves encoding ids and aliases', () => {
    expect(resolveEncodingId('UTF-8')).toBe('utf8');
    expect(resolveEncodingId('utf-8')).toBe('utf8');
    expect(resolveEncodingId('GBK')).toBe('gb18030');
    expect(resolveEncodingId('gb2312')).toBe('gb18030');
    expect(resolveEncodingId('UTF-16LE')).toBe('utf16le');
    expect(resolveEncodingId('utf-16-be')).toBe('utf16be');
    expect(resolveEncodingId('Shift_JIS')).toBe('shift_jis');
    expect(resolveEncodingId('cp932')).toBe('shift_jis');
    expect(resolveEncodingId('made-up-encoding')).toBeNull();
    expect(resolveEncodingId('')).toBeNull();
    expect(resolveEncodingId(null)).toBeNull();
  });

  it('reports human readable encoding names', () => {
    expect(getEncodingName('utf8')).toBe('UTF-8');
    expect(getEncodingName('gb18030')).toBe('GB18030');
    expect(getEncodingName('utf16le')).toBe('UTF-16 LE');
    expect(getEncodingName('utf16be')).toBe('UTF-16 BE');
    expect(getEncodingName('big5')).toBe('Big5');
    expect(getEncodingName('shift_jis')).toBe('Shift_JIS');
    expect(getEncodingName('windows-1252')).toBe('Windows-1252');
    expect(getEncodingName('iso-8859-2')).toBe('ISO-8859-2');
  });
});
