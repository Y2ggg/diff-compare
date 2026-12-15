import { describe, expect, it } from 'vitest';
import { buildHtmlReport, computeDiff, DEFAULT_DIFF_OPTIONS } from '../../src/lib';
import type { DiffOptions, HtmlReportParams } from '../../src/shared/model';
import { DEMO_PAIR } from '../fixtures/demoPair';

const OPTIONS: DiffOptions = DEFAULT_DIFF_OPTIONS;
const IGNORE_CASE: DiffOptions = { ignoreCase: true, ignoreWhitespace: false };
const IGNORE_WS: DiffOptions = { ignoreCase: false, ignoreWhitespace: true };
const IGNORE_BOTH: DiffOptions = { ignoreCase: true, ignoreWhitespace: true };

function makeReport(
  leftName: string,
  rightName: string,
  leftText: string,
  rightText: string,
  options: DiffOptions = OPTIONS,
  extra: Partial<HtmlReportParams> = {},
): string {
  const result = computeDiff(leftText, rightText, options);
  return buildHtmlReport({
    leftName,
    rightName,
    leftText,
    rightText,
    result,
    options,
    generatedAt: new Date(2026, 11, 15, 9, 5, 7),
    ...extra,
  });
}

function countOccurrences(haystack: string, needle: string): number {
  return haystack.split(needle).length - 1;
}

describe('buildHtmlReport — demo pair', () => {
  const leftName = DEMO_PAIR.left.name;
  const rightName = DEMO_PAIR.right.name;
  const result = computeDiff(DEMO_PAIR.left.text, DEMO_PAIR.right.text, OPTIONS);
  const html = buildHtmlReport({
    leftName,
    rightName,
    leftText: DEMO_PAIR.left.text,
    rightText: DEMO_PAIR.right.text,
    result,
    options: OPTIONS,
    generatedAt: new Date(2026, 11, 15, 9, 5, 7),
    leftMeta: { path: 'examples/release-notes-v2.4.md', encoding: 'UTF-8', eol: '\n' },
    rightMeta: { path: 'examples/release-notes-v2.5.md', encoding: 'UTF-8', eol: '\n' },
  });

  it('is a complete, self-contained HTML document with no scripts or external resources', () => {
    expect(html.startsWith('<!DOCTYPE html>')).toBe(true);
    expect(html).toContain('<html lang="zh-CN">');
    expect(html).toContain('<meta charset="utf-8">');
    expect(html).toContain('<meta name="viewport" content="width=device-width, initial-scale=1">');
    expect(html).toContain(`<title>DiffCompare 对比报告 · ${leftName} ↔ ${rightName}</title>`);
    expect(html.trimEnd().endsWith('</html>')).toBe(true);
    expect(countOccurrences(html, '<style>')).toBe(1);
    expect(countOccurrences(html, '</style>')).toBe(1);
    // No scripts, no external links, no remote assets, no inline event handlers.
    expect(html).not.toMatch(/<script/i);
    expect(html).not.toMatch(/<link\b/i);
    expect(html).not.toMatch(/<img\b/i);
    expect(html).not.toMatch(/https?:\/\//i);
    expect(html).not.toContain('url(');
    expect(html).not.toContain('@import');
    expect(html).not.toMatch(/\son\w+\s*=/i);
  });

  it('includes Chinese headings, file information, stats and legend', () => {
    for (const text of [
      'DiffCompare',
      '文本对比报告',
      '文件信息',
      '差异详情',
      '图例与说明',
      `发现 ${result.stats.blocks} 处差异`,
      '差异块',
      '新增',
      '修改',
      '删除',
      '末尾换行差异',
      '相同行',
      '相似度',
      '79.5%',
      '左侧',
      '右侧',
      '红色行',
      '绿色行',
      '左侧深红片段',
      '右侧深绿片段',
      '斜纹占位',
      'EOF 行',
      '忽略大小写与忽略空白均未启用。',
      '让每一处差异，清晰可见',
    ]) {
      expect(html, `missing text: ${text}`).toContain(text);
    }
    // File cards.
    expect(html).toContain(`examples/release-notes-v2.4.md`);
    expect(html).toContain(`examples/release-notes-v2.5.md`);
    expect(html).toContain('UTF-8');
    expect(html).toContain('LF');
    expect(html).toMatch(/\d+(\.\d+)? KB/);
    expect(html).toContain('title="examples/release-notes-v2.4.md"');
    // Options pills (both off).
    expect(html).toContain('<span class="option-pill">忽略大小写 · 关闭</span>');
    expect(html).toContain('<span class="option-pill">忽略空白 · 关闭</span>');
    expect(html).not.toContain('option-pill on');
    // Generated timestamp shown in header and footer.
    expect(html).toContain('生成时间：2026-12-15 09:05:07');
    expect(countOccurrences(html, '生成时间：2026-12-15 09:05:07')).toBe(2);
  });

  it('renders stat cards with the right numbers', () => {
    expect(html).toContain('<span class="stat-value">10</span><span class="stat-label">差异块</span>');
    expect(html).toContain('<span class="stat-value">4</span><span class="stat-label">新增</span>');
    expect(html).toContain('<span class="stat-value">10</span><span class="stat-label">修改</span>');
    expect(html).toContain('<span class="stat-value">4</span><span class="stat-label">删除</span>');
    expect(html).toContain('<span class="stat-value">无</span><span class="stat-label">末尾换行差异</span>');
    expect(html).toContain('<span class="stat-value">30</span><span class="stat-label">相同行</span>');
    expect(html).toContain('<span class="stat-value">79.5%</span><span class="stat-label">相似度</span>');
  });

  it('renders an aligned side-by-side diff table with inline highlights', () => {
    expect(html).toContain('<table class="diff-table">');
    expect(html).toContain('<colgroup><col class="col-ln"><col class="col-code"><col class="col-ln"><col class="col-code"></colgroup>');
    expect(countOccurrences(html, '<th ')).toBe(4);
    expect(html).toContain(`左侧 · ${leftName}`);
    expect(html).toContain(`右侧 · ${rightName}`);
    expect(html).toContain('行号');

    // Row kinds and block linkage.
    expect(countOccurrences(html, 'data-row-kind="equal"')).toBe(result.stats.equal);
    expect(countOccurrences(html, 'data-row-kind="modified"')).toBe(result.stats.modified);
    expect(countOccurrences(html, 'data-row-kind="inserted"')).toBe(result.stats.added);
    expect(countOccurrences(html, 'data-row-kind="deleted"')).toBe(result.stats.removed);
    expect(countOccurrences(html, 'data-row-kind="eof"')).toBe(0);
    expect(countOccurrences(html, 'data-row-kind=')).toBe(result.rows.length);
    expect(html).toContain('data-block-index="0"');
    expect(html).toContain('data-block-index="9"');
    expect(html).toContain('class="row row-modified"');
    expect(html).toContain('class="row row-inserted"');
    expect(html).toContain('class="row row-deleted"');
    expect(html).toContain('class="row row-equal"');

    // Inline word/number/character highlights.
    expect(html).toContain('<span class="seg seg-del">38</span>');
    expect(html).toContain('<span class="seg seg-add">52</span>');
    expect(html).toContain('<span class="seg seg-del">与</span>');
    expect(html).toContain('<span class="seg seg-add">、</span>');
    expect(html).toContain('<span class="seg seg-add">与最近文档</span>');

    // Fillers for unpaired lines.
    expect(html).toContain('cell-filler');
    expect(html).toContain('filler-stripe');
    expect(html).toContain('cell-del-strong');
    expect(html).toContain('cell-add-strong');
    expect(html).toContain('cell-del');
    expect(html).toContain('cell-add');

    // Line numbers are rendered in gutter cells.
    expect(html).toContain('<td class="ln ln-left">1</td>');
    expect(html).toContain('<td class="ln ln-right">1</td>');
  });

  it('embeds print-friendly CSS', () => {
    expect(html).toContain('@media print');
    expect(html).toContain('@page');
    expect(html).toContain('print-color-adjust: exact');
    expect(html).toContain('page-break-inside: avoid');
    expect(html).toContain('background: var(--page)');
    expect(html).toContain('color-scheme: light');
  });
});

describe('buildHtmlReport — escaping and injection safety', () => {
  it('escapes names, paths, metadata and line contents', () => {
    const leftName = '左<script>alert("x")</script>&"名"';
    const rightName = "右'文件'";
    const safeLine = '<img src=x onerror=alert(1)> & "quoted"';
    const scriptLine = "<script>alert('x')</script> & 'single'";
    const leftText = `${safeLine}\n${scriptLine}\nplain line`;
    // Right side extends the script line, so the left side renders it as one equal
    // (and therefore contiguous) escaped run while the right side adds a highlight.
    const rightText = `${safeLine}\n${scriptLine} changed\nplain line`;
    const html = makeReport(leftName, rightName, leftText, rightText, OPTIONS, {
      leftMeta: { path: '/tmp/<evil>&"path".txt', encoding: 'UTF-8 <x>', eol: '\r\n' },
      rightMeta: { path: null, encoding: "utf-8'", eol: '\r' },
    });

    // No raw tags or scripts from user content.
    expect(html).not.toMatch(/<script/i);
    expect(html).not.toMatch(/<img\b/i);
    expect(html).not.toContain('<evil');
    expect(html).not.toMatch(/<b\b/i);
    expect(countOccurrences(html, '<style>')).toBe(1);
    expect(countOccurrences(html, '</style>')).toBe(1);

    // Escaped forms are present.
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt; &amp; &quot;quoted&quot;');
    expect(html).toContain('&lt;script&gt;alert(&#39;x&#39;)&lt;/script&gt; &amp; &#39;single&#39;');
    expect(html).toContain('左&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;&amp;&quot;名&quot;');
    expect(html).toContain('右&#39;文件&#39;');
    expect(html).toContain('/tmp/&lt;evil&gt;&amp;&quot;path&quot;.txt');
    expect(html).toContain('UTF-8 &lt;x&gt;');
    expect(html).toContain('utf-8&#39;');
    expect(html).toContain('title="/tmp/&lt;evil&gt;&amp;&quot;path&quot;.txt"');
    expect(html).toContain('CRLF');
    expect(html).toContain('<dd>CR</dd>');

    // Escaped content still rendered inside the diff table.
    expect(html).toContain('data-row-kind="modified"');
    expect(html).toContain('class="seg seg-add"');
    expect(html).toContain('<span class="seg seg-add"> changed</span>');
  });

  it('cannot be broken out of via </style> or closing tags in names or content', () => {
    const evilName = 'x</style><script>alert(1)</script>';
    const evilLine = '</td></tr><script>alert(2)</script>';
    const html = makeReport(evilName, 'right', evilLine, `${evilLine} changed`, OPTIONS);
    expect(countOccurrences(html, '</style>')).toBe(1);
    expect(countOccurrences(html, '<style>')).toBe(1);
    expect(html).not.toMatch(/<script/i);
    expect(html).not.toContain('</td></tr><script');
    expect(html).toContain('x&lt;/style&gt;&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).toContain('&lt;/td&gt;&lt;/tr&gt;&lt;script&gt;alert(2)&lt;/script&gt;');
  });
});

describe('buildHtmlReport — EOF rows', () => {
  it('renders left with newline / right without as semantic EOF row', () => {
    const html = makeReport('left-eol.txt', 'right-noeol.txt', 'line one\nline two\n', 'line one\nline two');
    expect(html).toContain('data-row-kind="eof"');
    expect(html).toMatch(/<tr class="row row-eof" data-row-kind="eof" data-block-index="0">/);
    expect(html).toContain('<td class="code cell-left cell-eof cell-eof-left">↵ 文件末尾有换行</td>');
    expect(html).toContain('<td class="code cell-right cell-eof cell-eof-right">⊘ 文件末尾无换行</td>');
    expect(html).toContain('发现 1 处差异');
    expect(html).toContain('末尾换行不同');
    expect(html).toContain('<span class="stat-value">有</span><span class="stat-label">末尾换行差异</span>');
    expect(countOccurrences(html, 'data-row-kind="equal"')).toBe(2);
  });

  it('renders left without newline / right with newline', () => {
    const html = makeReport('left-noeol.txt', 'right-eol.txt', 'line one\nline two', 'line one\nline two\n');
    expect(html).toContain('<td class="code cell-left cell-eof cell-eof-left">⊘ 文件末尾无换行</td>');
    expect(html).toContain('<td class="code cell-right cell-eof cell-eof-right">↵ 文件末尾有换行</td>');
  });

  it('links the EOF row to the last block when content also differs', () => {
    const html = makeReport('left.txt', 'right.txt', 'a\nb', 'a\nc\n');
    expect(html).toContain('data-row-kind="modified" data-block-index="0"');
    expect(html).toContain('data-row-kind="eof" data-block-index="1"');
    expect(countOccurrences(html, 'data-row-kind="eof"')).toBe(1);
    expect(html).toContain('发现 2 处差异');
  });
});

describe('buildHtmlReport — identical and empty documents', () => {
  it('shows a success banner and equal rows when files are identical', () => {
    const html = makeReport('same-left.txt', 'same-right.txt', 'same line\nsecond line\n', 'same line\nsecond line\n');
    expect(html).toContain('两侧内容完全一致');
    expect(html).toContain('两侧均为 2 行 · 无差异');
    expect(html).not.toContain('发现 ');
    expect(html).toContain('<span class="stat-value">0</span><span class="stat-label">差异块</span>');
    expect(html).toContain('<span class="stat-value">100%</span><span class="stat-label">相似度</span>');
    expect(html).toContain('class="banner banner-ok"');
    expect(html).not.toContain('class="banner banner-diff"');
    expect(html).toContain('<table class="diff-table">');
    expect(countOccurrences(html, 'data-row-kind="equal"')).toBe(2);
    expect(html).not.toContain('seg seg-del');
    expect(html).not.toContain('seg seg-add');
    expect(html).toContain('无差异');
  });

  it('shows an empty state when both documents are empty', () => {
    const html = makeReport('empty-left.txt', 'empty-right.txt', '', '');
    expect(html).toContain('两侧内容完全一致');
    expect(html).toContain('两份文档均为空 · 共 0 行');
    expect(html).toContain('两份文档均为空，没有可显示的内容。');
    expect(html).not.toContain('<table class="diff-table">');
    expect(html).not.toContain('data-row-kind=');
    expect(html).toContain('<span class="stat-value">100%</span><span class="stat-label">相似度</span>');
    expect(html).toContain('<span class="stat-value">0</span><span class="stat-label">相同行</span>');
    expect(html).not.toContain('data-row-kind="eof"');
  });
});

describe('buildHtmlReport — options, metadata and defaults', () => {
  it('reflects ignore options in pills and legend', () => {
    const both = makeReport('a.txt', 'b.txt', 'Hello  World\nfoo\n', 'hello world\nbar\n', IGNORE_BOTH);
    expect(both).toContain('<span class="option-pill on">忽略大小写 · 开启</span>');
    expect(both).toContain('<span class="option-pill on">忽略空白 · 开启</span>');
    expect(both).toContain('本报告已启用「忽略大小写」与「忽略空白」');
    expect(both).toContain('被忽略的差异不计入差异块与统计');

    const caseOnly = makeReport('a.txt', 'b.txt', 'Hello\nold\n', 'hello\nnew\n', IGNORE_CASE);
    expect(caseOnly).toContain('<span class="option-pill on">忽略大小写 · 开启</span>');
    expect(caseOnly).toContain('<span class="option-pill">忽略空白 · 关闭</span>');
    expect(caseOnly).toContain('本报告已启用「忽略大小写」，');

    const wsOnly = makeReport('a.txt', 'b.txt', 'a  b\nold\n', 'a b\nnew\n', IGNORE_WS);
    expect(wsOnly).toContain('<span class="option-pill">忽略大小写 · 关闭</span>');
    expect(wsOnly).toContain('<span class="option-pill on">忽略空白 · 开启</span>');
    expect(wsOnly).toContain('本报告已启用「忽略空白」，');
  });

  it('handles missing metadata with placeholders and default generation time', () => {
    const html = makeReport('left.txt', 'right.txt', 'a\n', 'b\n');
    expect(html).not.toContain('undefined');
    expect(html).not.toContain('null');
    expect(html).toContain('file-path-none');
    expect(html).toContain('生成时间：');
    expect(html).toMatch(/生成时间：\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/);
    // Without path/encoding/eol meta the file cards show placeholders.
    expect(html).toContain('<dd class="mono file-path file-path-none">—</dd>');
    expect(countOccurrences(html, '—')).toBeGreaterThanOrEqual(6);
  });

  it('formats EOL labels and metadata', () => {
    const html = makeReport('left.txt', 'right.txt', 'a\n', 'b\n', OPTIONS, {
      leftMeta: { path: null, encoding: 'GB18030', eol: '\r\n' },
      rightMeta: { path: '/Users/me/right.txt', encoding: 'UTF-16LE', eol: '\n' },
    });
    expect(html).toContain('GB18030');
    expect(html).toContain('UTF-16LE');
    expect(html).toContain('<dd>CRLF</dd>');
    expect(html).toContain('<dd>LF</dd>');
    expect(html).toContain('title="/Users/me/right.txt"');
  });

  it('renders deleted and inserted rows with fillers and block indices', () => {
    const html = makeReport('left.txt', 'right.txt', 'keep\nold line\n', 'keep\nnew line\nmore\n');
    expect(html).toContain('<tr class="row row-modified" data-row-kind="modified" data-block-index="0">');
    expect(html).toContain('<tr class="row row-inserted" data-row-kind="inserted" data-block-index="0">');
    expect(html).toContain('<tr class="row row-equal" data-row-kind="equal">');
    expect(html).toContain('<td class="ln ln-left"></td><td class="code cell-left cell-filler"><span class="filler-stripe" aria-hidden="true"></span></td>');

    const deletion = makeReport('left.txt', 'right.txt', 'keep\nold only\n', 'keep\n');
    expect(deletion).toContain('<tr class="row row-deleted" data-row-kind="deleted" data-block-index="0">');
    expect(deletion).toContain('<td class="code cell-left cell-del-strong">old only</td>');
    expect(deletion).toContain('<td class="ln ln-right"></td><td class="code cell-right cell-filler"><span class="filler-stripe" aria-hidden="true"></span></td>');
    // The line number cell for the deleted left line is present.
    expect(deletion).toContain('<td class="ln ln-left">2</td>');
  });
});
