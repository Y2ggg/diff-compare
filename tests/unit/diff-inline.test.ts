import { describe, expect, it } from 'vitest';
import { computeDiff, diffInline, tokenizeInline } from '../../src/lib';
import type { DiffOptions } from '../../src/shared/model';

const OPTIONS: DiffOptions = { ignoreCase: false, ignoreWhitespace: false };
const IGNORE_CASE: DiffOptions = { ignoreCase: true, ignoreWhitespace: false };
const IGNORE_WS: DiffOptions = { ignoreCase: false, ignoreWhitespace: true };
const IGNORE_BOTH: DiffOptions = { ignoreCase: true, ignoreWhitespace: true };

describe('tokenizeInline', () => {
  it('splits English words, camelCase, numbers, punctuation and whitespace', () => {
    expect(tokenizeInline('hello world')).toEqual(['hello', ' ', 'world']);
    expect(tokenizeInline('getUserName')).toEqual(['get', 'User', 'Name']);
    expect(tokenizeInline('HTTPServer')).toEqual(['HTTP', 'Server']);
    expect(tokenizeInline('XMLHttpRequest')).toEqual(['XML', 'Http', 'Request']);
    expect(tokenizeInline('foo_bar-baz')).toEqual(['foo', '_', 'bar', '-', 'baz']);
    expect(tokenizeInline('v2.4.0')).toEqual(['v', '2', '.', '4', '.', '0']);
    expect(tokenizeInline('38%')).toEqual(['38', '%']);
    expect(tokenizeInline('foo2bar')).toEqual(['foo', '2', 'bar']);
    expect(tokenizeInline('fooBAR')).toEqual(['foo', 'BAR']);
    expect(tokenizeInline('const x = 1;')).toEqual(['const', ' ', 'x', ' ', '=', ' ', '1', ';']);
  });

  it('splits CJK per character and keeps full-width punctuation as tokens', () => {
    expect(tokenizeInline('优化首次启动速度')).toEqual(['优', '化', '首', '次', '启', '动', '速', '度']);
    expect(tokenizeInline('优化，速度！')).toEqual(['优', '化', '，', '速', '度', '！']);
    expect(tokenizeInline('你好 world')).toEqual(['你', '好', ' ', 'world']);
    expect(tokenizeInline('中文abc123！')).toEqual(['中', '文', 'abc', '123', '！']);
    expect(tokenizeInline('书名号《测试》')).toEqual(['书', '名', '号', '《', '测', '试', '》']);
  });

  it('handles tabs, emoji and combining marks without splitting code points', () => {
    expect(tokenizeInline('a\tb')).toEqual(['a', '\t', 'b']);
    expect(tokenizeInline('a  \t b')).toEqual(['a', '  \t ', 'b']);
    expect(tokenizeInline('hello 👍')).toEqual(['hello', ' ', '👍']);
    expect(tokenizeInline('cafe\u0301')).toEqual(['cafe\u0301']);
    expect(tokenizeInline('⌘K')).toEqual(['⌘', 'K']);
  });

  it('always reconstructs the original line', () => {
    const samples = [
      '',
      'hello world',
      'getUserName()',
      '优化中文标点自动配对逻辑，支持书名号与引号嵌套',
      '  leading and trailing  ',
      'foo\tbar\r', // CR is kept as a symbol token when present
      'emoji 👍 and symbols → ± ×',
      'a1b2c3',
      '《书名号》「引号」【括号】',
    ];
    for (const sample of samples) {
      expect(tokenizeInline(sample).join('')).toBe(sample);
    }
  });
});

describe('diffInline — token level highlighting', () => {
  it('highlights an inserted English word', () => {
    const { left, right } = diffInline('hello world', 'hello brave world', OPTIONS);
    expect(left).toEqual([{ type: 'equal', text: 'hello world' }]);
    expect(right).toEqual([
      { type: 'equal', text: 'hello ' },
      { type: 'insert', text: 'brave ' },
      { type: 'equal', text: 'world' },
    ]);
  });

  it('uses camelCase boundaries for English identifiers', () => {
    const { left, right } = diffInline('const getUserName = 1;', 'const getUserNames = 1;', OPTIONS);
    expect(left).toEqual([
      { type: 'equal', text: 'const getUser' },
      { type: 'delete', text: 'Name' },
      { type: 'equal', text: ' = 1;' },
    ]);
    expect(right).toEqual([
      { type: 'equal', text: 'const getUser' },
      { type: 'insert', text: 'Names' },
      { type: 'equal', text: ' = 1;' },
    ]);
  });

  it('highlights Chinese changes per character', () => {
    const { left, right } = diffInline('优化中文分词效果', '优化中文分词能力', OPTIONS);
    expect(left).toEqual([
      { type: 'equal', text: '优化中文分词' },
      { type: 'delete', text: '效果' },
    ]);
    expect(right).toEqual([
      { type: 'equal', text: '优化中文分词' },
      { type: 'insert', text: '能力' },
    ]);
  });

  it('keeps numeric tokens together and highlights only changed numbers', () => {
    const version = diffInline('版本 2.4.0', '版本 2.5.0', OPTIONS);
    expect(version.left).toEqual([
      { type: 'equal', text: '版本 2.' },
      { type: 'delete', text: '4' },
      { type: 'equal', text: '.0' },
    ]);
    expect(version.right).toEqual([
      { type: 'equal', text: '版本 2.' },
      { type: 'insert', text: '5' },
      { type: 'equal', text: '.0' },
    ]);

    const percent = diffInline('缩短 38%', '缩短 52%', OPTIONS);
    expect(percent.left).toEqual([
      { type: 'equal', text: '缩短 ' },
      { type: 'delete', text: '38' },
      { type: 'equal', text: '%' },
    ]);
    expect(percent.right).toEqual([
      { type: 'equal', text: '缩短 ' },
      { type: 'insert', text: '52' },
      { type: 'equal', text: '%' },
    ]);
  });

  it('highlights punctuation changes', () => {
    const { left, right } = diffInline('foo(a, b);', 'foo(a; b);', OPTIONS);
    expect(left).toEqual([
      { type: 'equal', text: 'foo(a' },
      { type: 'delete', text: ',' },
      { type: 'equal', text: ' b);' },
    ]);
    expect(right).toEqual([
      { type: 'equal', text: 'foo(a' },
      { type: 'insert', text: ';' },
      { type: 'equal', text: ' b);' },
    ]);
  });

  it('highlights whitespace changes when ignoreWhitespace is off', () => {
    const spaces = diffInline('a  b', 'a b', OPTIONS);
    expect(spaces.left).toEqual([
      { type: 'equal', text: 'a' },
      { type: 'delete', text: '  ' },
      { type: 'equal', text: 'b' },
    ]);
    expect(spaces.right).toEqual([
      { type: 'equal', text: 'a' },
      { type: 'insert', text: ' ' },
      { type: 'equal', text: 'b' },
    ]);

    const tabs = diffInline('a\tb', 'a b', OPTIONS);
    expect(tabs.left).toEqual([
      { type: 'equal', text: 'a' },
      { type: 'delete', text: '\t' },
      { type: 'equal', text: 'b' },
    ]);
    expect(tabs.right).toEqual([
      { type: 'equal', text: 'a' },
      { type: 'insert', text: ' ' },
      { type: 'equal', text: 'b' },
    ]);
  });

  it('handles empty lines', () => {
    expect(diffInline('', 'abc', OPTIONS)).toEqual({
      left: [],
      right: [{ type: 'insert', text: 'abc' }],
    });
    expect(diffInline('abc', '', OPTIONS)).toEqual({
      left: [{ type: 'delete', text: 'abc' }],
      right: [],
    });
    expect(diffInline('', '', OPTIONS)).toEqual({ left: [], right: [] });
  });
});

describe('diffInline — ignore options', () => {
  it('ignoreCase does not highlight case-only differences', () => {
    const { left, right } = diffInline('Hello World', 'HELLO Brave World', IGNORE_CASE);
    expect(left).toEqual([{ type: 'equal', text: 'Hello World' }]);
    expect(right).toEqual([
      { type: 'equal', text: 'HELLO ' },
      { type: 'insert', text: 'Brave ' },
      { type: 'equal', text: 'World' },
    ]);
  });

  it('ignoreCase still highlights real word differences', () => {
    const { left, right } = diffInline('Hello World', 'hello word', IGNORE_CASE);
    expect(left).toEqual([
      { type: 'equal', text: 'Hello ' },
      { type: 'delete', text: 'World' },
    ]);
    expect(right).toEqual([
      { type: 'equal', text: 'hello ' },
      { type: 'insert', text: 'word' },
    ]);
  });

  it('ignoreWhitespace does not highlight whitespace-only changes', () => {
    const inner = diffInline('a  b c', 'a b d', IGNORE_WS);
    expect(inner.left).toEqual([
      { type: 'equal', text: 'a  b ' },
      { type: 'delete', text: 'c' },
    ]);
    expect(inner.right).toEqual([
      { type: 'equal', text: 'a b ' },
      { type: 'insert', text: 'd' },
    ]);

    const edges = diffInline('  alpha beta  ', 'alpha beta delta', IGNORE_WS);
    expect(edges.left).toEqual([{ type: 'equal', text: '  alpha beta  ' }]);
    expect(edges.right).toEqual([
      { type: 'equal', text: 'alpha beta' },
      { type: 'insert', text: ' delta' },
    ]);
  });

  it('ignoreWhitespace treats runs of spaces/tabs as equal', () => {
    const result = diffInline('a\t\tb', 'a b', IGNORE_WS);
    expect(result).toEqual({
      left: [{ type: 'equal', text: 'a\t\tb' }],
      right: [{ type: 'equal', text: 'a b' }],
    });
  });

  it('combines ignoreCase and ignoreWhitespace', () => {
    const { left, right } = diffInline('  Hello   World  ', 'hello brave world', IGNORE_BOTH);
    // Prefix whitespace is ignored; Hello/hello and World/world are not highlighted.
    expect(left.some((segment) => segment.type === 'delete')).toBe(false);
    expect(right).toEqual([
      { type: 'equal', text: 'hello ' },
      { type: 'insert', text: 'brave ' },
      { type: 'equal', text: 'world' },
    ]);
    expect(left.map((segment) => segment.text).join('')).toBe('  Hello   World  ');
  });
});

describe('diffInline — structural invariants', () => {
  const pairs: Array<[string, string]> = [
    ['', ''],
    ['', 'abc'],
    ['abc', ''],
    ['same', 'same'],
    ['hello world', 'hello brave world'],
    ['getUserName', 'getUserNames'],
    ['优化中文分词效果', '优化中文分词能力'],
    ['a  b', 'a b'],
    ['a  b', 'A B'],
    ['foo(a, b);', 'foo(a; b);'],
    ['line with trailing   ', 'line with trailing'],
    ['  leading', 'leading'],
    ['x', 'y'],
    ['版本 2.4.0', '版本 2.5.0'],
    ['中文 mixed English 123！', '中文 mixed English 456？'],
    ['<script>alert(1)</script>', '<script>alert(2)</script>'],
  ];
  const optionSets: DiffOptions[] = [OPTIONS, IGNORE_CASE, IGNORE_WS, IGNORE_BOTH];

  it('segments concatenate to the original text and use the correct types', () => {
    for (const options of optionSets) {
      for (const [leftText, rightText] of pairs) {
        const { left, right } = diffInline(leftText, rightText, options);
        expect(left.map((segment) => segment.text).join('')).toBe(leftText);
        expect(right.map((segment) => segment.text).join('')).toBe(rightText);
        for (const [side, segments] of [
          ['left', left],
          ['right', right],
        ] as const) {
          for (let i = 0; i < segments.length; i++) {
            const segment = segments[i];
            expect(segment.text).not.toBe('');
            if (side === 'left') expect(segment.type).not.toBe('insert');
            else expect(segment.type).not.toBe('delete');
            if (i > 0) expect(segment.type).not.toBe(segments[i - 1].type);
          }
        }
      }
    }
  });
});

describe('diffInline — integration with computeDiff', () => {
  it('produces inline highlights for modified rows in a diff', () => {
    const result = computeDiff(
      '- 优化首次启动速度，冷启动时间缩短 38%\n- 支持通过快捷键 ⌘K 快速切换笔记与标签\n',
      '- 优化首次启动速度，冷启动时间缩短 52%\n- 支持通过快捷键 ⌘K 快速切换笔记、标签与最近文档\n',
    );
    expect(result.rows.map((row) => row.kind)).toEqual(['modified', 'modified']);
    const numberRow = result.rows[0];
    expect(numberRow.left?.segments.some((segment) => segment.type === 'delete' && segment.text === '38')).toBe(true);
    expect(numberRow.right?.segments.some((segment) => segment.type === 'insert' && segment.text === '52')).toBe(true);

    const chineseRow = result.rows[1];
    expect(chineseRow.left?.segments).toContainEqual({ type: 'delete', text: '与' });
    expect(chineseRow.right?.segments).toContainEqual({ type: 'insert', text: '、' });
    expect(chineseRow.right?.segments.some((segment) => segment.type === 'insert' && segment.text === '与最近文档')).toBe(true);
  });

  it('honours ignore options in the inline segments of modified rows', () => {
    const result = computeDiff('Hello World\nold\n', 'HELLO Brave World\nnew\n', IGNORE_CASE);
    expect(result.rows.map((row) => row.kind)).toEqual(['modified', 'modified']);
    expect(result.rows[0].left?.segments).toEqual([{ type: 'equal', text: 'Hello World' }]);
    expect(result.rows[0].right?.segments).toEqual([
      { type: 'equal', text: 'HELLO ' },
      { type: 'insert', text: 'Brave ' },
      { type: 'equal', text: 'World' },
    ]);

    const ws = computeDiff('a  b old\n', 'a b new\n', IGNORE_WS);
    expect(ws.rows[0].kind).toBe('modified');
    expect(ws.rows[0].left?.segments).toEqual([
      { type: 'equal', text: 'a  b ' },
      { type: 'delete', text: 'old' },
    ]);
    expect(ws.rows[0].right?.segments).toEqual([
      { type: 'equal', text: 'a b ' },
      { type: 'insert', text: 'new' },
    ]);
  });
});
