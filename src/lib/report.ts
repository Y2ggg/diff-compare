import type {
  DiffCell,
  DiffOptions,
  DiffResult,
  DiffRow,
  HtmlReportParams,
  ReportMeta,
} from '../shared/model';
import { resolveDiffOptions } from './options';
import { utf8ByteLength } from './text';

const NO_DATA = '—';

function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => {
    switch (ch) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '"':
        return '&quot;';
      default:
        return '&#39;';
    }
  });
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function formatTimestamp(date: Date): string {
  const safe = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date();
  return `${safe.getFullYear()}-${pad2(safe.getMonth() + 1)}-${pad2(safe.getDate())} ${pad2(
    safe.getHours(),
  )}:${pad2(safe.getMinutes())}:${pad2(safe.getSeconds())}`;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return NO_DATA;
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatSimilarity(similarity: number): string {
  const safe = Number.isFinite(similarity) ? Math.min(1, Math.max(0, similarity)) : 0;
  const fixed = (safe * 100).toFixed(1);
  return `${fixed.endsWith('.0') ? fixed.slice(0, -2) : fixed}%`;
}

function normalizeEolLabel(eol: string | undefined): string {
  if (!eol) return NO_DATA;
  if (eol === '\n') return 'LF';
  if (eol === '\r\n') return 'CRLF';
  if (eol === '\r') return 'CR';
  return eol;
}

function cellLineNo(cell: DiffCell | null): string {
  return cell ? String(cell.lineNo) : '';
}

/** Plain (non-inline) content for equal rows and unpaired lines. */
function renderPlainCell(cell: DiffCell | null): string {
  const text = cell?.text ?? '';
  return text === '' ? '&#8203;' : escapeHtml(text);
}

/** Inline highlighted content for paired (modified) rows. */
function renderSegments(cell: DiffCell | null): string {
  if (!cell) return '';
  if (cell.segments.length === 0) {
    return cell.text === '' ? '&#8203;' : escapeHtml(cell.text);
  }
  let html = '';
  for (const segment of cell.segments) {
    const text = escapeHtml(segment.text);
    if (segment.type === 'delete') html += `<span class="seg seg-del">${text}</span>`;
    else if (segment.type === 'insert') html += `<span class="seg seg-add">${text}</span>`;
    else html += text;
  }
  return html === '' ? '&#8203;' : html;
}

function fillerCell(side: 'left' | 'right'): string {
  return `<td class="code cell-${side} cell-filler"><span class="filler-stripe" aria-hidden="true"></span></td>`;
}

function rowAttributes(row: DiffRow): string {
  const block = row.blockIndex === null ? '' : ` data-block-index="${row.blockIndex}"`;
  return `data-row-kind="${row.kind}"${block}`;
}

function renderRow(row: DiffRow): string {
  const attrs = rowAttributes(row);
  if (row.kind === 'equal') {
    return (
      `<tr class="row row-equal" ${attrs}>` +
      `<td class="ln ln-left">${cellLineNo(row.left)}</td>` +
      `<td class="code cell-left">${renderPlainCell(row.left)}</td>` +
      `<td class="ln ln-right">${cellLineNo(row.right)}</td>` +
      `<td class="code cell-right">${renderPlainCell(row.right)}</td>` +
      `</tr>`
    );
  }
  if (row.kind === 'modified') {
    return (
      `<tr class="row row-modified" ${attrs}>` +
      `<td class="ln ln-left">${cellLineNo(row.left)}</td>` +
      `<td class="code cell-left cell-del">${renderSegments(row.left)}</td>` +
      `<td class="ln ln-right">${cellLineNo(row.right)}</td>` +
      `<td class="code cell-right cell-add">${renderSegments(row.right)}</td>` +
      `</tr>`
    );
  }
  if (row.kind === 'deleted') {
    return (
      `<tr class="row row-deleted" ${attrs}>` +
      `<td class="ln ln-left">${cellLineNo(row.left)}</td>` +
      `<td class="code cell-left cell-del-strong">${renderPlainCell(row.left)}</td>` +
      `<td class="ln ln-right"></td>` +
      `${fillerCell('right')}` +
      `</tr>`
    );
  }
  if (row.kind === 'inserted') {
    return (
      `<tr class="row row-inserted" ${attrs}>` +
      `<td class="ln ln-left"></td>` +
      `${fillerCell('left')}` +
      `<td class="ln ln-right">${cellLineNo(row.right)}</td>` +
      `<td class="code cell-right cell-add-strong">${renderPlainCell(row.right)}</td>` +
      `</tr>`
    );
  }
  // EOF marker row: left and right each show their own trailing-newline state.
  const eof = row.eof ?? { left: false, right: false };
  const leftMessage = eof.left ? '↵ 文件末尾有换行' : '⊘ 文件末尾无换行';
  const rightMessage = eof.right ? '↵ 文件末尾有换行' : '⊘ 文件末尾无换行';
  return (
    `<tr class="row row-eof" ${attrs}>` +
    `<td class="ln ln-left"></td>` +
    `<td class="code cell-left cell-eof cell-eof-left">${escapeHtml(leftMessage)}</td>` +
    `<td class="ln ln-right"></td>` +
    `<td class="code cell-right cell-eof cell-eof-right">${escapeHtml(rightMessage)}</td>` +
    `</tr>`
  );
}

function renderDiffTable(rows: DiffRow[], leftName: string, rightName: string): string {
  if (rows.length === 0) {
    return `<div class="empty-state">两份文档均为空，没有可显示的内容。</div>`;
  }
  const body = rows.map(renderRow).join('\n');
  return (
    `<div class="table-wrap">\n` +
    `<table class="diff-table">\n` +
    `  <colgroup><col class="col-ln"><col class="col-code"><col class="col-ln"><col class="col-code"></colgroup>\n` +
    `  <thead><tr>` +
    `<th class="th-ln" scope="col">行号</th>` +
    `<th class="th-code th-left" scope="col">左侧 · ${escapeHtml(leftName)}</th>` +
    `<th class="th-ln" scope="col">行号</th>` +
    `<th class="th-code th-right" scope="col">右侧 · ${escapeHtml(rightName)}</th>` +
    `</tr></thead>\n` +
    `  <tbody>\n${body}\n  </tbody>\n` +
    `</table>\n` +
    `</div>`
  );
}

function renderFileCard(
  side: 'left' | 'right',
  name: string,
  meta: ReportMeta | undefined,
  lineCount: number,
  text: string,
): string {
  const badge = side === 'left' ? '左侧' : '右侧';
  const path = meta?.path ? escapeHtml(meta.path) : NO_DATA;
  const pathTitle = meta?.path ? ` title="${escapeHtml(meta.path)}"` : '';
  const pathClass = meta?.path ? 'mono file-path' : 'mono file-path file-path-none';
  return (
    `<article class="file-card file-card-${side}">` +
    `<header class="file-card-head">` +
    `<span class="side-badge side-${side}">${badge}</span>` +
    `<h3 class="file-name" title="${escapeHtml(name)}">${escapeHtml(name)}</h3>` +
    `</header>` +
    `<dl class="file-meta">` +
    `<div class="meta-row"><dt>路径</dt><dd class="${pathClass}"${pathTitle}>${path}</dd></div>` +
    `<div class="meta-row"><dt>编码</dt><dd>${escapeHtml(meta?.encoding || NO_DATA)}</dd></div>` +
    `<div class="meta-row"><dt>换行</dt><dd>${escapeHtml(normalizeEolLabel(meta?.eol))}</dd></div>` +
    `<div class="meta-row"><dt>行数</dt><dd>${lineCount}</dd></div>` +
    `<div class="meta-row"><dt>大小</dt><dd>${formatBytes(utf8ByteLength(text))}</dd></div>` +
    `</dl>` +
    `</article>`
  );
}

interface StatCard {
  label: string;
  value: string;
  cls: string;
}

function renderStatCards(cards: StatCard[]): string {
  return cards
    .map(
      (card) =>
        `<div class="stat-card ${card.cls}"><span class="stat-value">${escapeHtml(
          card.value,
        )}</span><span class="stat-label">${escapeHtml(card.label)}</span></div>`,
    )
    .join('');
}

function renderLegend(options: DiffOptions): string {
  const ignoreParts: string[] = [];
  if (options.ignoreCase) ignoreParts.push('「忽略大小写」');
  if (options.ignoreWhitespace) ignoreParts.push('「忽略空白」');
  let ignoreNote: string;
  if (ignoreParts.length > 0) {
    ignoreNote = `本报告已启用${ignoreParts.join('与')}，被忽略的差异不计入差异块与统计，也不会被高亮。`;
  } else {
    ignoreNote = '忽略大小写与忽略空白均未启用。';
  }
  return (
    `<section class="panel legend-panel">` +
    `<div class="section-head"><h2 class="section-title">图例与说明</h2></div>` +
    `<ul class="legend-list">` +
    `<li><span class="swatch swatch-del"></span><span><strong>红色行</strong>：左侧被删除的行，或修改前的旧内容。</span></li>` +
    `<li><span class="swatch swatch-add"></span><span><strong>绿色行</strong>：右侧新增的行，或修改后的新内容。</span></li>` +
    `<li><span class="swatch swatch-del-inline"></span><span><strong>左侧深红片段</strong>：修改行内被替换或删除的词 / 字符。</span></li>` +
    `<li><span class="swatch swatch-add-inline"></span><span><strong>右侧深绿片段</strong>：修改行内新增或替换后的词 / 字符。</span></li>` +
    `<li><span class="swatch swatch-filler"></span><span><strong>斜纹占位</strong>：该侧在同一对齐行没有对应内容（由新增或删除造成）。</span></li>` +
    `<li><span class="swatch swatch-eof"></span><span><strong>EOF 行</strong>：两份文件末尾换行状态不同（一方有换行、一方没有）；在应用中可单独复制合并修正。</span></li>` +
    `</ul>` +
    `<p class="legend-note">行内高亮按单词（camelCase 会拆分）、数字、空白、标点及中文逐字切分；未配对的行整行高亮。${escapeHtml(
      ignoreNote,
    )}</p>` +
    `</section>`
  );
}

const REPORT_STYLES = `
:root {
  color-scheme: light;
  --ink: #1f2430;
  --ink-soft: #5b6474;
  --ink-faint: #8b93a3;
  --page: #eef0f5;
  --sheet: #ffffff;
  --soft: #f6f7f9;
  --border: #e4e7ee;
  --border-strong: #cfd4de;
  --accent: #4f46e5;
  --accent-soft: #eef0ff;
  --accent-border: #c9cbf8;
  --add-bg: #eaf7f0;
  --add-strong: #d5f1e1;
  --add-ink: #0e6b3b;
  --add-inline: #a8e6c2;
  --add-inline-ink: #084d29;
  --del-bg: #fdeeee;
  --del-strong: #fadcdc;
  --del-ink: #a32b2b;
  --del-inline: #f7baba;
  --del-inline-ink: #7a1b1b;
  --filler-bg: #f4f5f8;
  --filler-stripe: #e9ebf0;
  --ok-bg: #ecf8f1;
  --ok-border: #b7e6cb;
  --ok-ink: #0f6b3a;
  --diff-bg: #fff7ed;
  --diff-border: #f5d6b0;
  --diff-ink: #9a4a0b;
  --sans: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans SC", sans-serif;
  --mono: ui-monospace, "SFMono-Regular", "SF Mono", Menlo, Consolas, "Liberation Mono", "PingFang SC", "Microsoft YaHei", monospace;
}
* { box-sizing: border-box; }
html { -webkit-text-size-adjust: 100%; }
body {
  margin: 0;
  padding: 28px 20px 48px;
  background: var(--page);
  color: var(--ink);
  font-family: var(--sans);
  font-size: 14px;
  line-height: 1.6;
  -webkit-font-smoothing: antialiased;
}
.report {
  max-width: 1240px;
  margin: 0 auto;
  padding: 36px 40px 26px;
  background: var(--sheet);
  border: 1px solid var(--border);
  border-radius: 16px;
  box-shadow: 0 18px 48px rgba(31, 36, 48, 0.08), 0 2px 6px rgba(31, 36, 48, 0.04);
}
.report-header { padding-bottom: 20px; border-bottom: 1px solid var(--border); }
.brand-row { display: flex; align-items: center; justify-content: space-between; gap: 16px; flex-wrap: wrap; }
.brand { display: inline-flex; align-items: center; gap: 8px; font-size: 13px; color: var(--ink-soft); }
.brand-mark { color: var(--accent); font-size: 15px; line-height: 1; }
.brand-name { font-weight: 700; color: var(--ink); letter-spacing: 0.01em; }
.brand-divider { color: var(--ink-faint); }
.brand-tag { letter-spacing: 0.08em; font-size: 11.5px; text-transform: uppercase; color: var(--ink-soft); }
.report-time { font-size: 12px; color: var(--ink-faint); font-variant-numeric: tabular-nums; }
.report-title { margin: 18px 0 6px; font-size: 25px; line-height: 1.35; font-weight: 750; letter-spacing: -0.01em; overflow-wrap: anywhere; }
.title-arrow { color: var(--accent); font-weight: 500; padding: 0 4px; }
.report-subtitle { margin: 0; color: var(--ink-soft); font-size: 13px; }
.section-title { display: flex; align-items: center; gap: 8px; margin: 0; font-size: 15px; font-weight: 700; letter-spacing: 0.01em; }
.section-title::before { content: ""; display: inline-block; width: 3px; height: 14px; border-radius: 2px; background: var(--accent); }
.section-head { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin-bottom: 12px; }
.section-note { font-size: 12px; color: var(--ink-faint); font-variant-numeric: tabular-nums; }
.panel { margin-top: 26px; }
.summary { margin-top: 22px; }
.banner { display: flex; align-items: center; gap: 12px; padding: 14px 18px; border: 1px solid; border-radius: 12px; }
.banner-ok { background: var(--ok-bg); border-color: var(--ok-border); color: var(--ok-ink); }
.banner-diff { background: var(--diff-bg); border-color: var(--diff-border); color: var(--diff-ink); }
.banner-icon { flex: 0 0 auto; display: inline-flex; align-items: center; justify-content: center; width: 26px; height: 26px; border-radius: 50%; font-size: 14px; font-weight: 700; background: rgba(255, 255, 255, 0.72); border: 1px solid currentColor; }
.banner-text { min-width: 0; }
.banner-title { font-size: 15px; font-weight: 750; line-height: 1.4; }
.banner-sub { margin-top: 2px; font-size: 12.5px; opacity: 0.86; overflow-wrap: anywhere; }
.stat-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(112px, 1fr)); gap: 10px; margin-top: 14px; }
.stat-card { display: flex; flex-direction: column; gap: 2px; padding: 11px 14px 12px; background: var(--soft); border: 1px solid var(--border); border-radius: 10px; }
.stat-value { font-size: 22px; font-weight: 750; line-height: 1.2; font-variant-numeric: tabular-nums; letter-spacing: -0.01em; }
.stat-label { font-size: 11.5px; color: var(--ink-soft); letter-spacing: 0.02em; }
.stat-add .stat-value { color: var(--add-ink); }
.stat-mod .stat-value { color: #b45309; }
.stat-del .stat-value { color: var(--del-ink); }
.stat-eof .stat-value { color: #3b5bdb; }
.stat-sim .stat-value { color: var(--accent); }
.stat-equal .stat-value { color: var(--ink-soft); }
.stat-blocks .stat-value { color: var(--ink); }
.options-line { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px; }
.option-pill { display: inline-flex; align-items: center; gap: 6px; padding: 3px 10px; font-size: 12px; border-radius: 999px; border: 1px solid var(--border); color: var(--ink-soft); background: var(--sheet); }
.option-pill::before { content: ""; width: 6px; height: 6px; border-radius: 50%; background: var(--border-strong); }
.option-pill.on { color: var(--accent); background: var(--accent-soft); border-color: var(--accent-border); }
.option-pill.on::before { background: var(--accent); }
.file-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }
.file-card { padding: 14px 16px 12px; background: var(--soft); border: 1px solid var(--border); border-radius: 12px; min-width: 0; }
.file-card-left { border-top: 3px solid #e7a3a3; }
.file-card-right { border-top: 3px solid #93d5b0; }
.file-card-head { display: flex; align-items: center; gap: 8px; min-width: 0; }
.side-badge { flex: 0 0 auto; padding: 1px 8px; border-radius: 999px; font-size: 11px; font-weight: 600; letter-spacing: 0.04em; }
.side-left { background: var(--del-bg); color: var(--del-ink); border: 1px solid #f2c4c4; }
.side-right { background: var(--add-bg); color: var(--add-ink); border: 1px solid #b9e6cc; }
.file-name { margin: 0; font-size: 14px; font-weight: 700; overflow-wrap: anywhere; min-width: 0; }
.file-meta { margin: 10px 0 0; display: grid; gap: 4px; }
.meta-row { display: grid; grid-template-columns: 52px minmax(0, 1fr); gap: 8px; align-items: baseline; }
.meta-row dt { color: var(--ink-faint); font-size: 12px; }
.meta-row dd { margin: 0; font-size: 12.5px; overflow-wrap: anywhere; }
.mono { font-family: var(--mono); font-size: 12px; }
.file-path { word-break: break-all; }
.file-path-none { color: var(--ink-faint); }
.diff-panel .section-head { margin-bottom: 12px; }
.table-wrap { border: 1px solid var(--border); border-radius: 12px; overflow-x: auto; background: var(--sheet); }
.diff-table { width: 100%; min-width: 780px; border-collapse: collapse; table-layout: fixed; font-family: var(--mono); font-size: 12.5px; line-height: 1.62; }
.diff-table col.col-ln { width: 58px; }
.diff-table col.col-code { width: calc((100% - 116px) / 2); }
.diff-table thead th { padding: 9px 12px; background: #f8f9fb; border-bottom: 1px solid var(--border); font-family: var(--sans); font-size: 12px; font-weight: 650; color: var(--ink-soft); text-align: left; letter-spacing: 0.01em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.diff-table thead th.th-ln { text-align: right; color: var(--ink-faint); font-weight: 600; }
.diff-table thead th.th-left { border-right: 2px solid var(--border-strong); }
.diff-table td { padding: 3px 12px; height: 24px; vertical-align: top; }
.diff-table td.ln { text-align: right; color: var(--ink-faint); font-size: 11.5px; font-variant-numeric: tabular-nums; user-select: none; background: #fafbfc; border-right: 1px solid var(--border); padding-left: 6px; padding-right: 9px; }
.diff-table td.code { white-space: pre-wrap; overflow-wrap: anywhere; word-break: break-word; tab-size: 4; }
.diff-table td.cell-left { border-right: 2px solid var(--border-strong); }
.diff-table tr.row-equal td { border-top: 1px solid #f4f5f8; }
.diff-table tr.row-equal:hover td.code { background: #fafbfc; }
.diff-table tr.row-modified .cell-del { background: var(--del-bg); }
.diff-table tr.row-modified .cell-add { background: var(--add-bg); }
.diff-table tr.row-deleted .cell-del-strong { background: var(--del-strong); }
.diff-table tr.row-inserted .cell-add-strong { background: var(--add-strong); }
.diff-table tr.row-eof .cell-eof-left { background: var(--del-bg); color: var(--del-ink); font-family: var(--sans); font-weight: 650; font-size: 12.5px; }
.diff-table tr.row-eof .cell-eof-right { background: var(--add-bg); color: var(--add-ink); font-family: var(--sans); font-weight: 650; font-size: 12.5px; }
.diff-table tr.row-modified td.ln-left, .diff-table tr.row-deleted td.ln-left, .diff-table tr.row-eof td.ln-left { background: #fbf1f1; color: #a35a5a; }
.diff-table tr.row-modified td.ln-right, .diff-table tr.row-inserted td.ln-right, .diff-table tr.row-eof td.ln-right { background: #f0f9f4; color: #3f7d5a; }
.diff-table td.cell-filler { background-color: var(--filler-bg); background-image: repeating-linear-gradient(-45deg, transparent 0 5px, var(--filler-stripe) 5px 10px); }
.filler-stripe { display: inline-block; width: 1px; height: 1px; }
.seg { border-radius: 3px; padding: 1px; margin: 0 -1px; -webkit-box-decoration-break: clone; box-decoration-break: clone; }
.seg-del { background: var(--del-inline); color: var(--del-inline-ink); box-shadow: inset 0 -1px 0 #e28b8b; }
.seg-add { background: var(--add-inline); color: var(--add-inline-ink); box-shadow: inset 0 -1px 0 #7ccfa0; }
.empty-state { padding: 34px 16px; text-align: center; color: var(--ink-soft); background: var(--soft); border: 1px dashed var(--border-strong); border-radius: 12px; font-size: 13px; }
.legend-list { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px 20px; }
.legend-list li { display: flex; align-items: flex-start; gap: 9px; font-size: 12.5px; color: var(--ink-soft); line-height: 1.6; }
.legend-list strong { color: var(--ink); font-weight: 650; }
.swatch { flex: 0 0 auto; width: 18px; height: 14px; margin-top: 2px; border-radius: 4px; border: 1px solid var(--border-strong); }
.swatch-del { background: var(--del-strong); border-color: #efc0c0; }
.swatch-add { background: var(--add-strong); border-color: #b4e6c8; }
.swatch-del-inline { background: var(--del-inline); border-color: #e79b9b; }
.swatch-add-inline { background: var(--add-inline); border-color: #84d6a8; }
.swatch-filler { background-color: var(--filler-bg); background-image: repeating-linear-gradient(-45deg, transparent 0 4px, var(--filler-stripe) 4px 8px); }
.swatch-eof { background: linear-gradient(90deg, var(--del-strong) 0 50%, var(--add-strong) 50% 100%); }
.legend-note { margin: 12px 0 0; font-size: 12px; color: var(--ink-faint); line-height: 1.7; }
.report-footer { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin-top: 28px; padding-top: 14px; border-top: 1px solid var(--border); color: var(--ink-faint); font-size: 11.5px; }
@media (max-width: 820px) {
  body { padding: 12px 10px 28px; }
  .report { padding: 22px 16px 18px; border-radius: 12px; }
  .report-title { font-size: 20px; }
  .file-grid { grid-template-columns: minmax(0, 1fr); }
  .legend-list { grid-template-columns: minmax(0, 1fr); }
}
@media print {
  @page { size: A4 landscape; margin: 11mm; }
  html, body { background: #ffffff; }
  body { padding: 0; font-size: 10pt; }
  .report { max-width: none; margin: 0; padding: 0; border: 0; border-radius: 0; box-shadow: none; }
  .diff-table { min-width: 0; font-size: 9pt; }
  .table-wrap { overflow: visible; border-radius: 0; }
  .diff-table thead { display: table-header-group; }
  .diff-table tr { page-break-inside: avoid; break-inside: avoid; }
  .panel, .banner, .file-card, .stat-card { box-shadow: none; }
  * { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
}
`;

/**
 * Build a self-contained, print-friendly HTML diff report.
 *
 * The report contains no scripts and loads no external resources: CSS is
 * embedded, every piece of user text is HTML-escaped, and the diff is rendered
 * as a side-by-side aligned table with inline highlights and EOF rows.
 */
export function buildHtmlReport(params: HtmlReportParams): string {
  const leftText = typeof params.leftText === 'string' ? params.leftText : '';
  const rightText = typeof params.rightText === 'string' ? params.rightText : '';
  const leftName = params.leftName || '左侧文本';
  const rightName = params.rightName || '右侧文本';
  const result: DiffResult = params.result;
  const stats = result.stats;
  const options = resolveDiffOptions(params.options ?? result.options);
  const generatedAt =
    params.generatedAt instanceof Date && !Number.isNaN(params.generatedAt.getTime())
      ? params.generatedAt
      : new Date();
  const timeText = formatTimestamp(generatedAt);

  const identical = stats.blocks === 0;
  const bothEmpty = stats.leftLines === 0 && stats.rightLines === 0;
  let bannerTitle: string;
  let bannerSub: string;
  if (identical) {
    bannerTitle = '两侧内容完全一致';
    bannerSub = bothEmpty
      ? '两份文档均为空 · 共 0 行'
      : `两侧均为 ${stats.leftLines} 行 · 无差异`;
  } else {
    bannerTitle = `发现 ${stats.blocks} 处差异`;
    const parts = [
      `左侧 ${stats.leftLines} 行`,
      `右侧 ${stats.rightLines} 行`,
      `新增 ${stats.added}`,
      `修改 ${stats.modified}`,
      `删除 ${stats.removed}`,
    ];
    if (stats.eofChanged) parts.push('末尾换行不同');
    bannerSub = parts.join(' · ');
  }

  const statCards: StatCard[] = [
    { label: '差异块', value: String(stats.blocks), cls: 'stat-blocks' },
    { label: '新增', value: String(stats.added), cls: 'stat-add' },
    { label: '修改', value: String(stats.modified), cls: 'stat-mod' },
    { label: '删除', value: String(stats.removed), cls: 'stat-del' },
    { label: '末尾换行差异', value: stats.eofChanged ? '有' : '无', cls: 'stat-eof' },
    { label: '相同行', value: String(stats.equal), cls: 'stat-equal' },
    { label: '相似度', value: formatSimilarity(stats.similarity), cls: 'stat-sim' },
  ];

  const optionsLine =
    `<div class="options-line">` +
    `<span class="option-pill${options.ignoreCase ? ' on' : ''}">忽略大小写 · ${options.ignoreCase ? '开启' : '关闭'}</span>` +
    `<span class="option-pill${options.ignoreWhitespace ? ' on' : ''}">忽略空白 · ${options.ignoreWhitespace ? '开启' : '关闭'}</span>` +
    `</div>`;

  const filesSection =
    `<section class="panel files-panel">` +
    `<div class="section-head"><h2 class="section-title">文件信息</h2></div>` +
    `<div class="file-grid">` +
    renderFileCard('left', leftName, params.leftMeta, stats.leftLines, leftText) +
    renderFileCard('right', rightName, params.rightMeta, stats.rightLines, rightText) +
    `</div>` +
    `</section>`;

  const diffSection =
    `<section class="panel diff-panel">` +
    `<div class="section-head"><h2 class="section-title">差异详情</h2>` +
    `<span class="section-note">共 ${stats.totalRows} 行 · ${stats.blocks} 处差异</span></div>` +
    renderDiffTable(result.rows, leftName, rightName) +
    `</section>`;

  const html =
    `<!DOCTYPE html>\n` +
    `<html lang="zh-CN">\n` +
    `<head>\n` +
    `<meta charset="utf-8">\n` +
    `<meta name="viewport" content="width=device-width, initial-scale=1">\n` +
    `<meta name="generator" content="DiffCompare">\n` +
    `<title>DiffCompare 对比报告 · ${escapeHtml(leftName)} ↔ ${escapeHtml(rightName)}</title>\n` +
    `<style>${REPORT_STYLES}</style>\n` +
    `</head>\n` +
    `<body>\n` +
    `<main class="report">\n` +
    `<header class="report-header">\n` +
    `<div class="brand-row">` +
    `<div class="brand"><span class="brand-mark" aria-hidden="true">◈</span><span class="brand-name">DiffCompare</span><span class="brand-divider">/</span><span class="brand-tag">文本对比报告</span></div>` +
    `<div class="report-time">生成时间：${escapeHtml(timeText)}</div>` +
    `</div>\n` +
    `<h1 class="report-title">${escapeHtml(leftName)} <span class="title-arrow" aria-hidden="true">↔</span> ${escapeHtml(rightName)}</h1>\n` +
    `<p class="report-subtitle">让每一处差异，清晰可见 · 行级对齐 · 词级高亮 · 逐块合并</p>\n` +
    `</header>\n` +
    `<section class="summary">\n` +
    `<div class="banner ${identical ? 'banner-ok' : 'banner-diff'}">` +
    `<span class="banner-icon" aria-hidden="true">${identical ? '✓' : '≠'}</span>` +
    `<div class="banner-text"><div class="banner-title">${escapeHtml(bannerTitle)}</div><div class="banner-sub">${escapeHtml(bannerSub)}</div></div>` +
    `</div>\n` +
    `<div class="stat-grid">${renderStatCards(statCards)}</div>\n` +
    optionsLine +
    `\n</section>\n` +
    filesSection +
    `\n` +
    diffSection +
    `\n` +
    renderLegend(options) +
    `\n` +
    `<footer class="report-footer"><span>DiffCompare · 让每一处差异，清晰可见</span><span>生成时间：${escapeHtml(timeText)}</span></footer>\n` +
    `</main>\n` +
    `</body>\n` +
    `</html>\n`;

  return html;
}
