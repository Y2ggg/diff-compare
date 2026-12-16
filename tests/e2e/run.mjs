#!/usr/bin/env node
/**
 * DiffCompare Electron end-to-end test suite.
 *
 * Run with `npm run test:e2e` (builds first) or `E2E_SKIP_BUILD=1 npm run test:e2e`.
 * Use `E2E_GREP=merge` to run only tests whose name contains a substring.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { _electron as electron } from 'playwright';
import iconv from 'iconv-lite';
import { prepareFixtures } from './fixtures.mjs';

const require = createRequire(import.meta.url);
const electronPath = require('electron');

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
// Use a neutral directory outside the repo so screenshots never contain the
// contributor's local username / checkout path.
const TMP = '/tmp/diffcompare-demo';
const SHOTS = path.join(ROOT, 'docs/screenshots');
fs.mkdirSync(SHOTS, { recursive: true });
fs.mkdirSync(TMP, { recursive: true });

const fixtures = prepareFixtures(TMP);
const tests = [];
const test = (name, fn) => tests.push({ name, fn });

/* -------------------------------------------------------------------------- */
/* Helpers                                                                    */
/* -------------------------------------------------------------------------- */

function cleanEnv(extra = {}) {
  const env = { ...process.env, ...extra };
  delete env.ELECTRON_RUN_AS_NODE;
  return env;
}

async function launch({ files = [], args = [], env = {} } = {}) {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'diffcompare-e2e-'));
  const fullArgs = ['.', `--user-data-dir=${userDataDir}`];
  if (files[0]) fullArgs.push(`--open-left=${files[0]}`);
  if (files[1]) fullArgs.push(`--open-right=${files[1]}`);
  fullArgs.push(...args);
  const app = await electron.launch({
    args: fullArgs,
    cwd: ROOT,
    env: cleanEnv(env),
    executablePath: electronPath,
  });
  const page = await app.firstWindow();
  const pageErrors = [];
  const consoleErrors = [];
  page.on('pageerror', (err) => pageErrors.push(String(err)));
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  await page.waitForLoadState('domcontentloaded');
  await page.waitForSelector('[data-testid="titlebar"]', { timeout: 20_000 });
  return { app, page, userDataDir, pageErrors, consoleErrors };
}

async function close(ctx) {
  try {
    await ctx.app.close();
  } catch {
    /* already closed */
  }
  try {
    fs.rmSync(ctx.userDataDir, { recursive: true, force: true });
  } catch {
    /* ignore */
  }
}

const sel = (id) => `[data-testid="${id}"]`;
const LEFT_PANE = '[data-testid="diff-pane-left"]';
const RIGHT_PANE = '[data-testid="diff-pane-right"]';
const ROW_SEL = `${LEFT_PANE} [data-testid="diff-row"]`;
const GAP_SEL = `${LEFT_PANE} [data-testid="collapsed-gap"]`;
const rowKindSel = (kind) => `${ROW_SEL}[data-row-kind="${kind}"]`;
const count = (page, id) => page.locator(sel(id)).count();
const countSel = (page, selector) => page.locator(selector).count();
const text = async (page, id) => (await page.locator(sel(id)).first().innerText()).trim();
const visible = (page, id, timeout = 10_000) =>
  page.locator(sel(id)).first().waitFor({ state: 'visible', timeout });
const hidden = (page, id, timeout = 10_000) =>
  page.locator(sel(id)).first().waitFor({ state: 'hidden', timeout });
const click = async (page, id) => {
  await page.locator(sel(id)).first().click();
};

async function settle(page, ms = 280) {
  await page.waitForTimeout(ms);
}

async function waitFor(fn, { timeout = 8000, interval = 100, message = 'condition' } = {}) {
  const start = Date.now();
  let lastErr;
  while (Date.now() - start < timeout) {
    try {
      const value = await fn();
      if (value) return value;
    } catch (err) {
      lastErr = err;
    }
    await new Promise((r) => setTimeout(r, interval));
  }
  throw new Error(`Timed out waiting for ${message}${lastErr ? `: ${lastErr}` : ''}`);
}

async function shot(page, name) {
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(220);
  const target = path.join(SHOTS, name);
  await page.screenshot({ path: target });
  console.log(`    screenshot → docs/screenshots/${name}`);
  return target;
}

async function blockCount(page) {
  return count(page, 'overview-mark');
}

async function setTheme(page, theme) {
  const current = await page.evaluate(() => document.documentElement.dataset.theme);
  if (current !== theme) {
    await click(page, 'theme-toggle');
    await settle(page, 420);
  }
  const next = await page.evaluate(() => document.documentElement.dataset.theme);
  assert.equal(next, theme, `theme should be ${theme}`);
}

async function setWindowSize(app, width, height) {
  await app.evaluate(
    ({ BrowserWindow, screen }, size) => {
      const win = BrowserWindow.getAllWindows()[0];
      const wa = screen.getPrimaryDisplay().workArea;
      win.setBounds({
        x: Math.round(wa.x + Math.max(0, (wa.width - size.width) / 2)),
        y: Math.round(wa.y + Math.max(0, (wa.height - size.height) / 2)),
        width: size.width,
        height: size.height,
      });
    },
    { width, height },
  );
  await new Promise((r) => setTimeout(r, 600));
}

async function ensureSidebar(page, open = true) {
  const isOpen = (await count(page, 'diff-sidebar')) > 0;
  if (isOpen !== open) {
    await click(page, 'toggle-sidebar');
    await settle(page, 400);
  }
  assert.equal((await count(page, 'diff-sidebar')) > 0, open, `sidebar should be ${open ? 'open' : 'closed'}`);
}

async function waitForRows(page) {
  await page.waitForSelector(ROW_SEL, { timeout: 15_000 });
  await settle(page);
}

async function openDemoFiles(app, page) {
  await stubOpenDialog(app, [fixtures.demoLeft, fixtures.demoRight]);
  await click(page, 'choose-files');
  await waitForRows(page);
  await waitForBlocks(page);
  await waitFor(async () => (await text(page, 'diff-counter')).replace(/\s+/g, ' ').startsWith('1 / '), {
    message: 'first difference selected',
  });
}

async function scrollPaneTop(page) {
  return page.evaluate(() => ({
    left: document.querySelector('[data-testid="diff-pane-left"]')?.scrollTop ?? -1,
    right: document.querySelector('[data-testid="diff-pane-right"]')?.scrollTop ?? -1,
  }));
}

async function waitForBlocks(page) {
  await waitFor(async () => (await blockCount(page)) > 0, { message: 'diff blocks' });
  await settle(page);
}

async function rowKinds(page) {
  const rows = await page.locator(ROW_SEL).evaluateAll((nodes) =>
    nodes.map((n) => ({
      kind: n.getAttribute('data-row-kind'),
      block: n.getAttribute('data-block-index'),
      active: n.getAttribute('data-active'),
    })),
  );
  return rows;
}

async function activeBlock(page) {
  const row = page.locator(`${ROW_SEL}[data-active="true"]`).first();
  if ((await row.count()) === 0) return null;
  const raw = await row.getAttribute('data-block-index');
  return raw === null || raw === '' ? null : Number(raw);
}

async function getMenuState(page, menuId) {
  return page.locator(sel(menuId)).first().getAttribute('aria-expanded');
}

async function stubSaveDialog(app, filePath) {
  await app.evaluate(({ dialog }, target) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: target });
  }, filePath);
}

async function stubOpenDialog(app, files) {
  await app.evaluate(({ dialog }, queue) => {
    const pending = [...queue];
    dialog.showOpenDialog = async () => ({
      canceled: pending.length === 0,
      filePaths: pending.length ? [pending.shift()] : [],
    });
  }, files);
}

async function assertClean(ctx) {
  if (ctx.pageErrors.length) {
    throw new Error(`Renderer page errors:\n${ctx.pageErrors.join('\n')}`);
  }
  if (ctx.consoleErrors.length) {
    throw new Error(`Renderer console errors:\n${ctx.consoleErrors.join('\n')}`);
  }
}

/* -------------------------------------------------------------------------- */
/* Tests                                                                      */
/* -------------------------------------------------------------------------- */

test('welcome, dual-pane workspace, themes & responsive screenshots', async () => {
  const ctx = await launch();
  const { app, page } = ctx;
  try {
    await visible(page, 'welcome');
    await visible(page, 'choose-files');
    await visible(page, 'paste-compare');
    await visible(page, 'welcome-dropzone');
    assert.equal(await count(page, 'load-sample'), 0, 'sample feature must be removed');
    assert.equal(await count(page, 'recent-item'), 0, 'fresh profile must have no recent history');
    assert.equal(await count(page, 'window-controls'), 1, 'custom window controls should render');
    assert.equal(await count(page, 'window-controls'), 1);
    assert.equal(await countSel(page, `${sel('window-controls')} button`), 3);
    assert.equal(await countSel(page, ROW_SEL), 0);
    const welcomeText = await page.locator(sel('welcome')).innerText();
    assert.ok(!welcomeText.includes('示例'), 'welcome should not advertise a sample feature');

    const initialTheme = await page.evaluate(() => document.documentElement.dataset.theme);
    assert.ok(initialTheme === 'light' || initialTheme === 'dark');

    // The initial window must fit inside the available work area.
    const initialWindow = await app.evaluate(({ BrowserWindow, screen }) => ({
      bounds: BrowserWindow.getAllWindows()[0].getBounds(),
      workArea: screen.getPrimaryDisplay().workArea,
    }));
    const { bounds, workArea } = initialWindow;
    // The minimum usable window is 1080x700. On tiny virtual displays (e.g. a
    // 1024px-wide CI runner) the min size wins over "fit the work area", so
    // allow the window to exceed a work area that is smaller than the minimum.
    const minWidth = Math.min(1080, workArea.width);
    const minHeight = Math.min(700, workArea.height);
    assert.ok(
      bounds.width >= minWidth && bounds.height >= minHeight,
      `initial window ${bounds.width}x${bounds.height} respects the available minimum ${minWidth}x${minHeight}`,
    );
    assert.ok(
      bounds.width <= Math.max(1080, workArea.width) + 1,
      `initial width ${bounds.width} exceeds the allowed maximum`,
    );
    assert.ok(
      bounds.height <= Math.max(700, workArea.height) + 1,
      `initial height ${bounds.height} exceeds the allowed maximum`,
    );
    assert.ok(bounds.x >= workArea.x - 1 && bounds.y >= workArea.y - 1, 'initial window is on screen');

    // Custom titlebar: traffic lights, brand and actions share one row.
    const titlebarRows = await page.evaluate(() => {
      const y = (selector) => document.querySelector(selector)?.getBoundingClientRect().top ?? -999;
      const controls = document.querySelector('[data-testid="window-controls"]')?.getBoundingClientRect();
      const brand = document.querySelector('.brand-name')?.getBoundingClientRect();
      const actions = document.querySelector('.titlebar-actions')?.getBoundingClientRect();
      return { controls, brand, actions };
    });
    assert.ok(titlebarRows.controls && titlebarRows.brand && titlebarRows.actions);
    assert.ok(titlebarRows.controls.left < titlebarRows.brand.left, 'controls sit left of the brand');
    assert.ok(titlebarRows.brand.right < titlebarRows.actions.left, 'brand sits left of actions');
    assert.ok(Math.abs(titlebarRows.controls.top + titlebarRows.controls.height / 2 - (titlebarRows.brand.top + titlebarRows.brand.height / 2)) < 4);

    // Capture the full design at 1440x900.
    await setWindowSize(app, 1440, 900);
    await setTheme(page, 'light');
    await shot(page, 'welcome-light.png');
    await setTheme(page, 'dark');
    await shot(page, 'welcome-dark.png');

    await setTheme(page, 'light');
    await openDemoFiles(app, page);

    const blocks = await blockCount(page);
    assert.ok(blocks >= 8 && blocks <= 16, `demo comparison should have 8-16 blocks, got ${blocks}`);
    const counter = await text(page, 'diff-counter');
    assert.equal(counter.replace(/\s+/g, ' '), `1 / ${blocks}`);
    assert.equal(await activeBlock(page), 0);

    // Both panes are always rendered as fixed side-by-side columns.
    const leftCount = await countSel(page, `${LEFT_PANE} [data-testid="diff-row"]`);
    const rightCount = await countSel(page, `${RIGHT_PANE} .diff-row:not(.diff-row--ghost)`);
    assert.equal(leftCount, rightCount, 'both panes should render the same aligned rows');
    assert.equal(await countSel(page, `${LEFT_PANE} .diff-row--ghost`), 1, 'trailing newline exposes an editable ghost line');
    assert.equal(await count(page, 'edit-left'), 0, 'no separate edit button: text rows are editable directly');
    const editableInputs = await countSel(page, 'textarea[data-diff-input]');
    assert.ok(editableInputs >= 80, `expected editable text lines across both panes, got ${editableInputs}`);
    assert.equal(
      await countSel(page, `${LEFT_PANE} textarea[data-diff-input]`),
      await countSel(page, `${RIGHT_PANE} textarea[data-diff-input]`),
      'both files expose the same number of editable lines',
    );
    const paneGeometry = await page.evaluate(() => {
      const l = document.querySelector('[data-testid="diff-pane-left"]')?.getBoundingClientRect();
      const r = document.querySelector('[data-testid="diff-pane-right"]')?.getBoundingClientRect();
      return { l, r, vw: window.innerWidth };
    });
    assert.ok(paneGeometry.l && paneGeometry.r);
    assert.ok(paneGeometry.l.left >= 0 && paneGeometry.l.right <= paneGeometry.vw + 1);
    assert.ok(paneGeometry.r.left >= 0 && paneGeometry.r.right <= paneGeometry.vw + 1, 'right pane must stay visible');
    assert.ok(Math.abs(paneGeometry.l.width - paneGeometry.r.width) <= 2, 'panes should have equal width');
    assert.ok(paneGeometry.r.left >= paneGeometry.l.right - 2, 'panes sit side by side');

    const rows = await rowKinds(page);
    const kinds = rows.reduce((acc, r) => {
      acc[r.kind] = (acc[r.kind] || 0) + 1;
      return acc;
    }, {});
    assert.ok(kinds.equal > 20, `expected equal rows, got ${JSON.stringify(kinds)}`);
    assert.ok(kinds.modified > 3, `expected modified rows, got ${JSON.stringify(kinds)}`);
    assert.ok(kinds.inserted > 2, `expected inserted rows, got ${JSON.stringify(kinds)}`);
    assert.ok(kinds.deleted > 0, `expected deleted rows, got ${JSON.stringify(kinds)}`);

    // Sidebar is closed by default to keep the workspace focused.
    assert.equal(await count(page, 'diff-sidebar'), 0, 'difference list should default to closed');
    await shot(page, 'workspace-light.png');
    await setTheme(page, 'dark');
    await shot(page, 'workspace-dark.png');
    await setTheme(page, 'light');

    // Optional navigator can still be opened and lists every block.
    await ensureSidebar(page, true);
    assert.equal(await count(page, 'sidebar-item'), blocks);
    await shot(page, 'workspace-sidebar.png');
    await ensureSidebar(page, false);

    // Wrap toggle keeps both panes side by side.
    await click(page, 'toggle-wrap');
    await settle(page, 500);
    assert.equal(await page.locator(sel('diff-table')).getAttribute('data-wrap'), 'false');
    assert.equal(await page.locator(sel('toggle-wrap')).getAttribute('aria-pressed'), 'false');
    const stillBoth = await page.evaluate(() => {
      const l = document.querySelector('[data-testid="diff-pane-left"]')?.getBoundingClientRect();
      const r = document.querySelector('[data-testid="diff-pane-right"]')?.getBoundingClientRect();
      return { l, r, vw: window.innerWidth };
    });
    assert.ok(stillBoth.l && stillBoth.r && stillBoth.r.right <= stillBoth.vw + 1, 'right pane stays visible when wrap is off');
    await click(page, 'toggle-wrap');
    await settle(page, 450);
    assert.equal(await page.locator(sel('diff-table')).getAttribute('data-wrap'), 'true');

    // Responsive check at a compact but realistic window size.
    await setWindowSize(app, 1180, 760);
    const vp = await page.evaluate(() => ({
      w: window.innerWidth,
      h: window.innerHeight,
      sw: document.documentElement.scrollWidth,
      bw: document.body.scrollWidth,
    }));
    // On displays narrower than the 1180px design target macOS clamps the
    // window; still verify that the compact layout has no horizontal overflow.
    const compactMin = Math.min(1120, Math.min(1180, workArea.width));
    assert.ok(vp.w >= compactMin - 24 && vp.w <= 1200, `window should be compact (~1180 or screen width), got ${vp.w}`);
    assert.ok(vp.sw <= vp.w + 1, `document overflows horizontally: ${vp.sw} > ${vp.w}`);
    await shot(page, 'workspace-compact.png');

    await assertClean(ctx);
  } finally {
    await close(ctx);
  }
});

test('navigate diffs, merge blocks, undo/redo', async () => {
  const ctx = await launch({ files: [fixtures.alpha, fixtures.beta] });
  const { page } = ctx;
  try {
    await waitForRows(page);
    await waitForBlocks(page);
    await ensureSidebar(page, true);
    assert.equal(await blockCount(page), 2);
    assert.equal((await text(page, 'diff-counter')).replace(/\s+/g, ' '), '1 / 2');

    // Modified block is active first; copy left -> right from the floating block action.
    await click(page, 'block-copy-right');
    await settle(page, 420);
    assert.equal(await blockCount(page), 1, 'modified block should disappear after copy');
    assert.equal(await countSel(page, rowKindSel('inserted')), 1);
    assert.equal((await text(page, 'diff-counter')).replace(/\s+/g, ' '), '1 / 1');

    // Undo / redo via buttons.
    await click(page, 'undo');
    await settle(page, 420);
    assert.equal(await blockCount(page), 2, 'undo should restore the modified block');
    await click(page, 'redo');
    await settle(page, 420);
    assert.equal(await blockCount(page), 1, 'redo should re-apply the merge');

    // Undo with keyboard (focus is on a button; this must not be swallowed).
    await page.keyboard.press('Meta+z');
    await settle(page, 420);
    assert.equal(await blockCount(page), 2, 'Cmd+Z should undo');
    await page.keyboard.press('Meta+Shift+z');
    await settle(page, 420);
    assert.equal(await blockCount(page), 1, 'Cmd+Shift+Z should redo');
    await page.keyboard.press('Meta+z');
    await settle(page, 420);
    assert.equal(await blockCount(page), 2);

    // Next diff → inserted block.
    await click(page, 'next-diff');
    await settle(page, 350);
    assert.equal((await text(page, 'diff-counter')).replace(/\s+/g, ' '), '2 / 2');
    const active = await activeBlock(page);
    assert.equal(active, 1);
    assert.equal(await countSel(page, `${sel('sidebar-item')}[data-active="true"]`), 1);

    // Copy inserted block (right-only) to the right → removes it from right.
    await click(page, 'copy-to-right');
    await settle(page, 420);
    assert.equal(await blockCount(page), 1);
    assert.equal(await countSel(page, rowKindSel('inserted')), 0);
    assert.equal((await text(page, 'diff-counter')).replace(/\s+/g, ' '), '1 / 1');

    // Copy the remaining modified block to the right → identical.
    await click(page, 'copy-to-right');
    await settle(page, 500);
    assert.equal(await blockCount(page), 0);
    await visible(page, 'identical-banner');
    assert.equal(await countSel(page, rowKindSel('equal')), 5);
    await shot(page, 'identical.png');

    // Undo twice → back to the initial 2 blocks, then copy right -> left.
    await click(page, 'undo');
    await settle(page, 420);
    await click(page, 'undo');
    await settle(page, 420);
    assert.equal(await blockCount(page), 2);

    // Select the modified block and copy right -> left.
    await page.locator(`${ROW_SEL}[data-row-kind="modified"]`).first().click();
    await settle(page, 300);
    await click(page, 'copy-to-left');
    await settle(page, 450);
    assert.equal(await blockCount(page), 1, 'only insertion block should remain');
    assert.equal(await countSel(page, rowKindSel('modified')), 0);
    await click(page, 'undo');
    await settle(page, 420);
    assert.equal(await blockCount(page), 2);

    await assertClean(ctx);
  } finally {
    await close(ctx);
  }
});

test('ignore case and whitespace options', async () => {
  const ctx = await launch({ files: [fixtures.ignoreLeft, fixtures.ignoreRight] });
  const { page } = ctx;
  try {
    await waitForRows(page);
    await waitForBlocks(page);
    assert.equal(await blockCount(page), 1);
    assert.equal(await countSel(page, rowKindSel('modified')), 1);

    await click(page, 'toggle-ignore-case');
    await settle(page, 420);
    assert.equal(await blockCount(page), 1, 'case-only ignore leaves whitespace diff');
    assert.equal(
      await page.locator(sel('toggle-ignore-case')).getAttribute('aria-pressed'),
      'true',
    );

    await click(page, 'toggle-ignore-whitespace');
    await settle(page, 480);
    assert.equal(await blockCount(page), 0, 'both options should make files identical');
    await visible(page, 'identical-banner');
    await shot(page, 'ignore-identical.png');

    await click(page, 'toggle-ignore-case');
    await settle(page, 480);
    assert.equal(await blockCount(page), 1, 'whitespace ignored, case differs again');
    assert.equal(await countSel(page, rowKindSel('modified')), 1);

    // Case ignored, whitespace still differs.
    await click(page, 'toggle-ignore-case');
    await settle(page, 480);
    assert.equal(await blockCount(page), 0, 'case-only diff now ignored');

    await click(page, 'toggle-ignore-whitespace');
    await settle(page, 480);
    assert.equal(await blockCount(page), 1, 'whitespace-only diff remains');

    await click(page, 'toggle-ignore-whitespace');
    await settle(page, 480);
    assert.equal(await blockCount(page), 0, 'both ignore options make it identical again');

    await assertClean(ctx);
  } finally {
    await close(ctx);
  }
});

test('diff-only collapse, gap expansion, and search across panes', async () => {
  const ctx = await launch({ files: [fixtures.demoLeft, fixtures.demoRight] });
  const { page } = ctx;
  try {
    await waitForRows(page);
    await waitForBlocks(page);
    const equalBefore = await countSel(page, rowKindSel('equal'));
    assert.ok(equalBefore > 15, `expected many equal rows, got ${equalBefore}`);

    await click(page, 'toggle-diff-only');
    await settle(page, 450);
    assert.equal(
      await page.locator(sel('toggle-diff-only')).getAttribute('aria-pressed'),
      'true',
    );
    const equalCollapsed = await countSel(page, rowKindSel('equal'));
    assert.equal(equalCollapsed, 0, 'equal rows should be hidden in diff-only mode');
    const gaps = await countSel(page, GAP_SEL);
    assert.ok(gaps > 0, 'expected collapsed equal gaps');
    await shot(page, 'diff-only.png');

    // Expand the first gap.
    await page.locator(GAP_SEL).first().click();
    await settle(page, 350);
    const equalExpanded = await countSel(page, rowKindSel('equal'));
    assert.ok(equalExpanded > 0, 'expanding a gap should reveal equal rows');

    // Search for a term that only exists in equal rows in the sample.
    await page.keyboard.press('Meta+f');
    await visible(page, 'search-bar');
    await page.locator(sel('search-input')).fill('问题修复');
    await settle(page, 400);
    const searchCount = await text(page, 'search-count');
    assert.match(searchCount, /^\d+ \/ [1-9]\d*$/, `unexpected search count: ${searchCount}`);

    const equalBeforeNav = await countSel(page, rowKindSel('equal'));
    await page.keyboard.press('Enter');
    await settle(page, 450);
    const equalAfterNav = await countSel(page, rowKindSel('equal'));
    assert.ok(
      equalAfterNav >= equalBeforeNav,
      'navigating to a hidden match should expand its gap (or keep it visible)',
    );
    const highlighted = await page
      .locator(`${sel('diff-table')} [data-search-hit="true"]`)
      .count();
    assert.ok(highlighted > 0, 'search matches should be highlighted');
    await shot(page, 'search.png');

    await page.keyboard.press('Escape');
    await settle(page, 300);
    assert.equal(await count(page, 'search-bar'), 0, 'Esc should close search');

    await click(page, 'toggle-diff-only');
    await settle(page, 450);
    assert.equal(
      await page.locator(sel('toggle-diff-only')).getAttribute('aria-pressed'),
      'false',
    );
    assert.ok(
      (await countSel(page, rowKindSel('equal'))) >= equalBefore,
      'all equal rows return when diff-only is off',
    );

    await assertClean(ctx);
  } finally {
    await close(ctx);
  }
});

test('direct live editing, undo, unsaved guard and pasted comparison', async () => {
  const ctx = await launch({ files: [fixtures.demoLeft, fixtures.demoRight] });
  const { page } = ctx;
  try {
    await waitForRows(page);
    await waitForBlocks(page);
    const blocksBefore = await blockCount(page);
    assert.ok(blocksBefore >= 8, `expected a multi-block demo diff, got ${blocksBefore}`);
    assert.equal(await count(page, 'edit-left'), 0, 'no edit buttons: text lines are editable directly');
    assert.equal(await count(page, 'edit-right'), 0, 'no edit buttons on the right either');
    assert.equal(await count(page, 'inline-editor'), 0, 'there is no separate edit mode');

    // Editing a line to exactly match the other side updates the diff live.
    const leftLine1 = page.locator('[data-testid="diff-input-left-1"]');
    await leftLine1.click();
    await leftLine1.fill('# 星河笔记 2.5.0 发布说明');
    await waitFor(async () => (await blockCount(page)) === blocksBefore - 1, {
      message: 'live diff should merge the first block as soon as the line matches',
    });
    assert.equal(await page.locator(sel('file-card-left')).getAttribute('data-dirty'), 'true');
    await settle(page, 700);

    // Plain keyboard typing also updates the diff live, with focus preserved.
    const leftLine3 = page.locator('[data-testid="diff-input-left-3"]');
    await leftLine3.click();
    await page.keyboard.press('Meta+ArrowRight');
    await page.keyboard.type('!');
    await waitFor(async () => (await leftLine3.inputValue()).endsWith('!'), {
      message: 'typed text should appear in the editable line',
    });
    assert.equal(
      await page.evaluate(() => document.activeElement?.getAttribute('data-testid')),
      'diff-input-left-3',
      'focus stays in the edited line',
    );
    await settle(page, 500);
    await shot(page, 'live-edit.png');

    // A different edit recreates the difference, live again.
    await leftLine1.click();
    await leftLine1.fill('# 星河笔记 2.6.0 发布说明');
    await waitFor(async () => (await blockCount(page)) === blocksBefore, {
      message: 'live diff should return to the original block count',
    });
    await settle(page, 400);

    // Undo from the title bar (after leaving the textarea) restores the whole burst.
    await page.locator(`${LEFT_PANE} .diff-gutter`).first().click();
    await settle(page, 250);
    assert.equal(await page.locator(sel('undo')).isDisabled(), false, 'undo should be enabled after editing');
    await click(page, 'undo');
    await settle(page, 700);
    await waitFor(
      async () => (await page.locator('[data-testid="diff-input-left-1"]').inputValue()) === '# 星河笔记 2.4.0 发布说明',
      { message: 'undo restores the original line' },
    );
    assert.ok(
      !(await page.locator('[data-testid="diff-input-left-3"]').inputValue()).endsWith('!'),
      'undo restores the typed change too',
    );
    assert.equal(
      await page.locator(sel('file-card-left')).getAttribute('data-dirty'),
      'false',
      'returning to the saved text clears dirty state',
    );

    // Unsaved changes still guard file replacement and leaving the comparison.
    await page.locator('[data-testid="diff-input-left-1"]').fill('# 星河笔记 2.6.0 发布说明');
    await waitFor(
      async () => (await page.locator(sel('file-card-left')).getAttribute('data-dirty')) === 'true',
      { message: 'dirty state after direct editing' },
    );
    await click(page, 'open-left');
    await visible(page, 'confirm-dialog');
    await shot(page, 'confirm-dialog.png');
    await click(page, 'confirm-cancel');
    await settle(page, 300);
    assert.equal(await count(page, 'confirm-dialog'), 0);
    await visible(page, 'diff-table');
    assert.equal(await page.locator(sel('file-card-left')).getAttribute('data-dirty'), 'true');

    await click(page, 'new-compare');
    await visible(page, 'confirm-dialog');
    await click(page, 'confirm-cancel');
    await settle(page, 300);
    await visible(page, 'diff-table');

    await click(page, 'new-compare');
    await visible(page, 'confirm-dialog');
    await click(page, 'confirm-continue');
    await settle(page, 450);
    await visible(page, 'welcome');

    // Paste two texts: two blank panes are immediately editable, no modal/apply step.
    await click(page, 'paste-compare');
    await waitFor(async () => (await countSel(page, 'textarea[data-diff-input]')) === 2, {
      message: 'two blank editable panes',
    });
    assert.equal(await count(page, 'inline-editor'), 0, 'pasted text uses the live panes, not a modal');
    assert.equal(
      await page.evaluate(() => document.activeElement?.getAttribute('data-testid')),
      'diff-input-left-1',
      'the left pane is focused for immediate typing/pasting',
    );
    await page.locator('[data-testid="diff-input-left-1"]').fill('alpha\nbeta\ngamma\n');
    await waitFor(async () => (await countSel(page, `${LEFT_PANE} [data-testid="diff-row"]`)) >= 3, {
      message: 'left lines appear live after paste',
    });
    await page.locator('[data-testid="diff-input-right-1"]').fill('alpha\nBETA\ngamma\ndelta\n');
    await waitForBlocks(page);
    await waitFor(
      async () => (await blockCount(page)) === 2 && (await countSel(page, rowKindSel('modified'))) === 1 &&
        (await countSel(page, rowKindSel('inserted'))) === 1,
      { message: 'pasted comparison rows (1 modified + 1 inserted)' },
    );

    // Editing the right line to match left updates chips/blocks immediately.
    await page.locator('[data-testid="diff-input-right-2"]').fill('beta');
    await waitFor(
      async () => (await countSel(page, rowKindSel('modified'))) === 0 && (await blockCount(page)) === 1,
      { message: 'live edit removes the modified block' },
    );
    assert.equal(
      await page.evaluate(() => document.activeElement?.getAttribute('data-testid')),
      'diff-input-right-2',
    );

    // Enter creates a new editable line; Backspace at its start merges it back.
    const gamma = page.locator('[data-testid="diff-input-left-3"]');
    await gamma.click();
    await page.keyboard.press('Meta+ArrowRight');
    await page.keyboard.press('Enter');
    await waitFor(
      async () =>
        (await page.evaluate(() => document.activeElement?.getAttribute('data-testid'))) === 'diff-input-left-4',
      { message: 'Enter moves the caret to a new editable line' },
    );
    await page.keyboard.type('tail');
    await waitFor(async () => (await page.locator('[data-testid="diff-input-left-4"]').inputValue()) === 'tail', {
      message: 'typing in the new line',
    });
    await page.evaluate(() => {
      const el = document.querySelector('[data-testid="diff-input-left-4"]');
      el.focus();
      el.setSelectionRange(0, 0);
    });
    await page.keyboard.press('Backspace');
    await waitFor(
      async () => (await page.locator('[data-testid="diff-input-left-3"]').inputValue()) === 'gammatail',
      { message: 'Backspace at line start merges into the previous line' },
    );
    assert.equal(await page.locator('[data-testid="diff-input-left-4"]').inputValue(), '');
    assert.equal(
      await page.evaluate(() => document.activeElement?.getAttribute('data-testid')),
      'diff-input-left-3',
    );
    await settle(page, 500);
    await assertClean(ctx);
  } finally {
    await close(ctx);
  }
});

test('CLI open, GBK/CRLF detection, merge and save in place', async () => {
  // Copy GBK fixture per run so previous run does not mutate expectations.
  const gbkLeft = path.join(TMP, 'gbk-left-run.txt');
  const gbkRight = path.join(TMP, 'gbk-right-run.txt');
  fs.copyFileSync(fixtures.gbkLeft, gbkLeft);
  fs.copyFileSync(fixtures.gbkRight, gbkRight);

  const ctx = await launch({ files: [gbkLeft, gbkRight] });
  const { page } = ctx;
  try {
    await waitForRows(page);
    await waitForBlocks(page);
    const leftCard = await text(page, 'file-card-left');
    const rightCard = await text(page, 'file-card-right');
    assert.ok(leftCard.includes('gbk-left-run.txt'), `left card: ${leftCard}`);
    assert.ok(/GB(K|18030|2312)/i.test(leftCard), `left encoding should be GBK-like: ${leftCard}`);
    assert.ok(leftCard.includes('CRLF'), `left EOL should be CRLF: ${leftCard}`);
    assert.ok(rightCard.includes('gbk-right-run.txt'), `right card: ${rightCard}`);
    assert.ok(rightCard.includes('UTF-8'), `right encoding should be UTF-8: ${rightCard}`);
    assert.ok(rightCard.includes('LF') && !rightCard.includes('CRLF'), `right EOL: ${rightCard}`);

    assert.equal(await blockCount(page), 1);
    assert.equal(await countSel(page, rowKindSel('modified')), 1);
    assert.equal(await countSel(page, rowKindSel('equal')), 2);

    // Make left match right.
    await click(page, 'copy-to-left');
    await settle(page, 500);
    assert.equal(await blockCount(page), 0);
    await visible(page, 'identical-banner');

    await click(page, 'save-left');
    await waitFor(
      () => {
        const decoded = iconv.decode(fs.readFileSync(gbkLeft), 'gbk');
        return decoded.includes('第二行（已修改）');
      },
      { message: 'saved GBK file to contain merged content' },
    );
    await settle(page, 500);
    const raw = fs.readFileSync(gbkLeft);
    assert.equal(raw[0], 0xb5, 'file should remain GBK encoded (first byte of 第)');
    assert.ok(!raw.equals(Buffer.from('第一行', 'utf8')), 'file must not be re-encoded as UTF-8');
    const decoded = iconv.decode(raw, 'gbk');
    assert.equal(decoded, '第一行\r\n第二行（已修改）\r\n第三行\r\n');
    assert.equal(
      await page.locator(sel('file-card-left')).getAttribute('data-dirty'),
      'false',
      'left card should be clean after save',
    );
    await shot(page, 'gbk-saved.png');
    await assertClean(ctx);
  } finally {
    await close(ctx);
  }
});

test('trailing newline difference and save', async () => {
  const eofA = path.join(TMP, 'eof-a-run.txt');
  const eofB = path.join(TMP, 'eof-b-run.txt');
  fs.copyFileSync(fixtures.eofA, eofA);
  fs.copyFileSync(fixtures.eofB, eofB);

  const ctx = await launch({ files: [eofA, eofB] });
  const { page } = ctx;
  try {
    await waitForRows(page);
    await waitForBlocks(page);
    assert.equal(await blockCount(page), 1);
    assert.equal(
      await countSel(page, rowKindSel('eof')),
      1,
      'EOF row should be rendered',
    );
    assert.ok((await count(page, 'diff-eof-row')) >= 1, 'EOF row should have testid');
    assert.equal(await countSel(page, rowKindSel('equal')), 2);
    await ensureSidebar(page, true);
    const sidebarText = await text(page, 'sidebar-item');
    assert.match(sidebarText, /换行|末尾/, `EOF sidebar item: ${sidebarText}`);
    await shot(page, 'eof-newline.png');

    // Active block is the EOF block; copy left (has newline) to right.
    await click(page, 'block-copy-right');
    await settle(page, 500);
    assert.equal(await blockCount(page), 0);
    assert.equal(await countSel(page, rowKindSel('eof')), 0);
    await visible(page, 'identical-banner');

    await click(page, 'undo');
    await settle(page, 450);
    assert.equal(await blockCount(page), 1);
    assert.equal(await countSel(page, rowKindSel('eof')), 1);

    await click(page, 'redo');
    await settle(page, 500);
    assert.equal(await blockCount(page), 0);

    await click(page, 'save-right');
    await waitFor(() => fs.readFileSync(eofB, 'utf8').endsWith('\n'), {
      message: 'right file to gain trailing newline',
    });
    assert.equal(fs.readFileSync(eofB, 'utf8'), 'line one\nline two\n');
    await assertClean(ctx);
  } finally {
    await close(ctx);
  }
});

test('export HTML report and unified diff patch', async () => {
  const ctx = await launch({ files: [fixtures.demoLeft, fixtures.demoRight] });
  const { app, page } = ctx;
  try {
    await waitForRows(page);
    await waitForBlocks(page);

    const htmlPath = path.join(TMP, 'report.html');
    const patchPath = path.join(TMP, 'changes.patch');
    for (const p of [htmlPath, patchPath]) fs.rmSync(p, { force: true });

    await stubSaveDialog(app, htmlPath);
    await click(page, 'export-menu');
    await visible(page, 'export-html');
    await shot(page, 'export-menu.png');
    await click(page, 'export-html');
    await waitFor(() => fs.existsSync(htmlPath) && fs.statSync(htmlPath).size > 2000, {
      message: 'HTML report file',
    });
    const html = fs.readFileSync(htmlPath, 'utf8');
    assert.match(html, /<!doctype html>/i);
    assert.ok(html.includes('星河笔记'), 'report should include content');
    assert.ok(html.includes('release-notes-v2.4.md'), 'report should include left name');
    assert.ok(html.includes('release-notes-v2.5.md'), 'report should include right name');
    assert.ok(!/<script\b/i.test(html), 'report must not contain scripts');
    await settle(page, 500);

    await stubSaveDialog(app, patchPath);
    await click(page, 'export-menu');
    await click(page, 'export-patch');
    await waitFor(() => fs.existsSync(patchPath) && fs.statSync(patchPath).size > 100, {
      message: 'patch file',
    });
    const patch = fs.readFileSync(patchPath, 'utf8');
    assert.match(patch, /^--- /);
    assert.match(patch, /\n\+\+\+ /);
    assert.match(patch, /\n@@ /);
    assert.ok(patch.includes('\n-') && patch.includes('\n+'), 'patch should contain removals and additions');
    await settle(page, 500);

    // Exporting a patch when identical must not open a save dialog.
    await click(page, 'new-compare');
    if ((await count(page, 'confirm-dialog')) > 0) {
      await click(page, 'confirm-continue');
    }
    await visible(page, 'welcome');
    await click(page, 'paste-compare');
    await waitFor(async () => (await countSel(page, 'textarea[data-diff-input]')) === 2, {
      message: 'blank editable panes',
    });
    await page.locator('[data-testid="diff-input-left-1"]').fill('same\ntext\n');
    await page.locator('[data-testid="diff-input-right-1"]').fill('same\ntext\n');
    await waitForRows(page);
    await visible(page, 'identical-banner');
    const patchPath2 = path.join(TMP, 'no-diff.patch');
    fs.rmSync(patchPath2, { force: true });
    await stubSaveDialog(app, patchPath2);
    await click(page, 'export-menu');
    await click(page, 'export-patch');
    await settle(page, 500);
    assert.equal(fs.existsSync(patchPath2), false, 'identical files must not produce a patch file');
    const toastText = (await page.locator(sel('toast')).allInnerTexts()).join(' ');
    assert.match(toastText, /一致|无需|没有/, `expected friendly toast, got: ${toastText}`);

    await assertClean(ctx);
  } finally {
    await close(ctx);
  }
});

test('native open dialog, recent comparisons, shortcuts and help', async () => {
  const ctx = await launch();
  const { app, page } = ctx;
  try {
    await visible(page, 'welcome');
    await stubOpenDialog(app, [fixtures.alpha, fixtures.beta]);
    await click(page, 'choose-files');
    await waitForRows(page);
    await waitForBlocks(page);
    assert.equal(await blockCount(page), 2);
    const leftCard = await text(page, 'file-card-left');
    assert.ok(leftCard.includes('alpha.txt'));
    assert.ok((await text(page, 'file-card-right')).includes('beta.txt'));

    // Back to welcome, recent pair should be listed and re-openable.
    await click(page, 'new-compare');
    await visible(page, 'welcome');
    await waitFor(async () => (await count(page, 'recent-item')) >= 1, {
      message: 'recent comparison entry',
    });
    await page.locator(sel('recent-item')).first().click();
    await waitForRows(page);
    await waitForBlocks(page);
    assert.equal(await blockCount(page), 2);

    // Native Chinese menus are installed with the expected commands.
    const menus = await app.evaluate(({ Menu }) =>
      Menu.getApplicationMenu().items.map((item) => ({
        label: item.label,
        items: item.submenu?.items.map((sub) => sub.label) ?? [],
      })),
    );
    const fileMenu = menus.find((m) => m.label === '文件');
    const compareMenu = menus.find((m) => m.label === '对比');
    const editMenu = menus.find((m) => m.label === '编辑');
    assert.ok(fileMenu && fileMenu.items.includes('打开左侧文件…'), 'file menu should be present');
    assert.ok(fileMenu.items.includes('导出 HTML 对比报告…'), 'export menu item should be present');
    assert.ok(!fileMenu.items.some((label) => label.includes('示例')), 'sample menu entry must be removed');
    assert.ok(compareMenu && compareMenu.items.includes('下一处差异'), 'compare menu should be present');
    assert.ok(editMenu && editMenu.items.includes('查找…'), 'edit menu should be present');
    assert.ok(
      !editMenu.items.some((label) => label.includes('编辑左侧') || label.includes('编辑右侧')),
      'separate edit commands are gone: text is edited directly in the comparison',
    );

    // Clicking a native menu item dispatches the same command path.
    const themeBefore = await page.evaluate(() => document.documentElement.dataset.theme);
    await app.evaluate(({ Menu }) => {
      const view = Menu.getApplicationMenu().items.find((i) => i.label === '查看');
      const item = view.submenu.items.find((i) => i.label === '切换主题');
      item.click();
    });
    await settle(page, 450);
    const themeAfter = await page.evaluate(() => document.documentElement.dataset.theme);
    assert.notEqual(themeAfter, themeBefore, 'menu theme command should toggle theme');

    // Recent list can be cleared explicitly.
    await click(page, 'new-compare');
    await visible(page, 'welcome');
    await waitFor(async () => (await count(page, 'recent-item')) >= 1, {
      message: 'recent entry before clearing',
    });
    await click(page, 'clear-recent');
    await settle(page, 300);
    assert.equal(await count(page, 'recent-item'), 0, 'clear recent should empty the list');

    // Shortcuts modal.
    await click(page, 'shortcuts-button');
    await visible(page, 'shortcuts-modal');
    await shot(page, 'shortcuts.png');
    await page.keyboard.press('Escape');
    await hidden(page, 'shortcuts-modal');

    await assertClean(ctx);
  } finally {
    await close(ctx);
  }
});


test('single-side workspace, opening the other side, swap, ? help and Alt navigation', async () => {
  const ctx = await launch({ files: [fixtures.alpha] });
  const { app, page } = ctx;
  try {
    await visible(page, 'waiting-state');
    assert.ok((await text(page, 'file-card-left')).includes('alpha.txt'));
    assert.equal(await countSel(page, ROW_SEL), 0);
    assert.equal(
      await page.locator(sel('copy-to-right')).isDisabled(),
      true,
      'merge actions disabled while waiting for right file',
    );
    await visible(page, 'open-right');
    await shot(page, 'single-side.png');

    // Open the second file via the empty right card (native dialog stubbed).
    await stubOpenDialog(app, [fixtures.beta]);
    await click(page, 'open-right');
    await waitForRows(page);
    await waitForBlocks(page);
    assert.equal(await blockCount(page), 2);
    assert.ok((await text(page, 'file-card-right')).includes('beta.txt'));
    assert.equal((await text(page, 'diff-counter')).replace(/\s+/g, ' '), '1 / 2');

    // `?` opens the shortcut sheet, Escape closes it.
    await page.keyboard.press('Shift+/');
    await visible(page, 'shortcuts-modal');
    await page.keyboard.press('Escape');
    await hidden(page, 'shortcuts-modal');

    // Alt+Down / Alt+Up navigate differences without registering menu accelerators.
    await page.keyboard.press('Alt+ArrowDown');
    await settle(page, 350);
    assert.equal((await text(page, 'diff-counter')).replace(/\s+/g, ' '), '2 / 2');
    await page.keyboard.press('Alt+ArrowUp');
    await settle(page, 350);
    assert.equal((await text(page, 'diff-counter')).replace(/\s+/g, ' '), '1 / 2');

    // Wrap toggle off / on.
    await click(page, 'toggle-wrap');
    await settle(page, 350);
    assert.equal(await page.locator(sel('diff-table')).getAttribute('data-wrap'), 'false');
    await click(page, 'toggle-wrap');
    await settle(page, 350);
    assert.equal(await page.locator(sel('diff-table')).getAttribute('data-wrap'), 'true');

    // Swap sides.
    await click(page, 'swap');
    await settle(page, 600);
    assert.ok((await text(page, 'file-card-left')).includes('beta.txt'), 'beta should move left');
    assert.ok((await text(page, 'file-card-right')).includes('alpha.txt'), 'alpha should move right');
    assert.equal(await blockCount(page), 2);
    assert.equal((await text(page, 'diff-counter')).replace(/\s+/g, ' '), '1 / 2');
    await assertClean(ctx);
  } finally {
    await close(ctx);
  }
});

test('drag and drop two files onto the welcome screen', async () => {
  const ctx = await launch();
  const { page } = ctx;
  try {
    await visible(page, 'welcome');
    await page.evaluate(() => {
      const dt = new DataTransfer();
      dt.items.add(new File(['one\ntwo\nthree\n'], 'drop-left.txt', { type: 'text/plain' }));
      dt.items.add(new File(['one\nTWO\nthree\nfour\n'], 'drop-right.txt', { type: 'text/plain' }));
      window.dispatchEvent(
        new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }),
      );
    });
    await waitForRows(page);
    await waitForBlocks(page);
    assert.equal(await blockCount(page), 2);
    assert.ok((await text(page, 'file-card-left')).includes('drop-left.txt'));
    assert.ok((await text(page, 'file-card-right')).includes('drop-right.txt'));
    assert.equal(await countSel(page, rowKindSel('modified')), 1);
    assert.equal(await countSel(page, rowKindSel('inserted')), 1);
    await assertClean(ctx);
  } finally {
    await close(ctx);
  }
});

test('save all (Cmd+S) with save-as dialogs and dirty state', async () => {
  const ctx = await launch();
  const { app, page } = ctx;
  try {
    // Pasted (untitled) documents have no path, so Cmd+S must ask for paths.
    await click(page, 'paste-compare');
    await waitFor(async () => (await countSel(page, 'textarea[data-diff-input]')) === 2, {
      message: 'blank editable panes',
    });
    await page.locator('[data-testid="diff-input-left-1"]').fill('# 左侧自定义内容\n\n第一段\n第二段\n');
    await page.locator('[data-testid="diff-input-right-1"]').fill('# 右侧自定义内容\n\n第一段\n第二段已修改\n');
    await waitForRows(page);
    await waitForBlocks(page);
    assert.equal(await page.locator(sel('file-card-left')).getAttribute('data-dirty'), 'true');
    assert.equal(await page.locator(sel('file-card-right')).getAttribute('data-dirty'), 'true');

    const leftPath = path.join(TMP, 'saved-left.md');
    const rightPath = path.join(TMP, 'saved-right.md');
    for (const p of [leftPath, rightPath]) fs.rmSync(p, { force: true });
    await app.evaluate(
      ({ dialog }, queue) => {
        const pending = [...queue];
        dialog.showSaveDialog = async () => ({
          canceled: pending.length === 0,
          filePath: pending.shift(),
        });
      },
      [leftPath, rightPath],
    );
    await page.keyboard.press('Meta+s');
    await waitFor(() => fs.existsSync(leftPath) && fs.existsSync(rightPath), {
      message: 'both files saved via Cmd+S',
    });
    await settle(page, 600);
    assert.equal(fs.readFileSync(leftPath, 'utf8'), '# 左侧自定义内容\n\n第一段\n第二段\n');
    assert.equal(fs.readFileSync(rightPath, 'utf8'), '# 右侧自定义内容\n\n第一段\n第二段已修改\n');
    assert.equal(await page.locator(sel('file-card-left')).getAttribute('data-dirty'), 'false');
    assert.equal(await page.locator(sel('file-card-right')).getAttribute('data-dirty'), 'false');
    assert.ok((await text(page, 'file-card-left')).includes('saved-left.md'));
    assert.ok((await text(page, 'file-card-right')).includes('saved-right.md'));
    await shot(page, 'save-as.png');
    await assertClean(ctx);
  } finally {
    await close(ctx);
  }
});

test('long lines keep both panes visible; independent horizontal scroll and synced vertical scroll', async () => {
  const ctx = await launch({ files: [fixtures.longLeft, fixtures.longRight] });
  const { app, page } = ctx;
  try {
    await waitForRows(page);
    await waitForBlocks(page);
    await setWindowSize(app, 1180, 760);
    await click(page, 'toggle-wrap');
    await settle(page, 650);
    assert.equal(await page.locator(sel('diff-table')).getAttribute('data-wrap'), 'false');

    const geometry = await page.evaluate(() => {
      const l = document.querySelector('[data-testid="diff-pane-left"]');
      const r = document.querySelector('[data-testid="diff-pane-right"]');
      const lr = l.getBoundingClientRect();
      const rr = r.getBoundingClientRect();
      return {
        lw: l.clientWidth,
        lsw: l.scrollWidth,
        rw: r.clientWidth,
        rsw: r.scrollWidth,
        lx: lr.x,
        lright: lr.right,
        rx: rr.x,
        rright: rr.right,
        vw: window.innerWidth,
        lTop: l.scrollTop,
        rTop: r.scrollTop,
      };
    });
    assert.ok(geometry.lw > 350 && geometry.rw > 350, `both panes need usable width: ${JSON.stringify(geometry)}`);
    assert.ok(geometry.lright <= geometry.vw + 1, 'left pane visible');
    assert.ok(geometry.rx < geometry.vw && geometry.rright <= geometry.vw + 1, 'right pane stays visible');
    assert.ok(geometry.lsw > geometry.lw, 'long left lines overflow horizontally inside the left pane');
    assert.ok(geometry.rsw > geometry.rw, 'long right lines overflow horizontally inside the right pane');
    assert.ok(Math.abs(geometry.lTop - geometry.rTop) <= 1, 'initial vertical scroll is synchronized');
    await shot(page, 'dual-panes-nowrap.png');

    // Scrolling the left pane horizontally must not hide the right pane nor move it.
    await page.locator(sel('diff-pane-left')).evaluate((el) => {
      el.scrollLeft = 260;
    });
    await settle(page, 350);
    const afterHScroll = await page.evaluate(() => {
      const l = document.querySelector('[data-testid="diff-pane-left"]');
      const r = document.querySelector('[data-testid="diff-pane-right"]');
      const g = l.querySelector('.diff-gutter');
      const lr = l.getBoundingClientRect();
      const gr = g.getBoundingClientRect();
      return {
        lLeft: l.scrollLeft,
        rLeft: r.scrollLeft,
        gutterOffset: gr.x - lr.x,
        rWidth: r.getBoundingClientRect().width,
        rRight: r.getBoundingClientRect().right,
        vw: window.innerWidth,
      };
    });
    assert.ok(afterHScroll.lLeft >= 250, 'left pane scrolled horizontally');
    assert.equal(afterHScroll.rLeft, 0, 'right pane keeps its own horizontal position');
    assert.ok(Math.abs(afterHScroll.gutterOffset) <= 1, 'line-number gutter stays sticky while scrolling');
    assert.ok(afterHScroll.rWidth > 350 && afterHScroll.rRight <= afterHScroll.vw + 1, 'right pane remains visible');

    // Vertical wheel over the right pane scrolls both panes and keeps rows aligned.
    const rightBox = await page.locator(sel('diff-pane-right')).boundingBox();
    await page.mouse.move(rightBox.x + rightBox.width / 2, rightBox.y + rightBox.height / 2);
    await page.mouse.wheel(0, 480);
    await settle(page, 500);
    const afterV = await page.evaluate(() => {
      const l = document.querySelector('[data-testid="diff-pane-left"]');
      const r = document.querySelector('[data-testid="diff-pane-right"]');
      const lRows = [...l.querySelectorAll('[data-row-index]')];
      const visible = lRows.find((row) => {
        const rect = row.getBoundingClientRect();
        const pane = l.getBoundingClientRect();
        return rect.top > pane.top + 20 && rect.bottom < pane.bottom - 20;
      });
      const index = visible?.getAttribute('data-row-index') ?? '25';
      const lr = l.querySelector(`[data-row-index="${index}"]`).getBoundingClientRect();
      const rr = r.querySelector(`[data-row-index="${index}"]`).getBoundingClientRect();
      return { lTop: l.scrollTop, rTop: r.scrollTop, lY: lr.y, rY: rr.y };
    });
    assert.ok(afterV.lTop > geometry.lTop, 'wheel over right pane scrolled down');
    assert.ok(Math.abs(afterV.lTop - afterV.rTop) <= 1, `vertical scroll synced: ${JSON.stringify(afterV)}`);
    assert.ok(Math.abs(afterV.lY - afterV.rY) <= 1, `rows aligned across panes: ${JSON.stringify(afterV)}`);

    // Wrapping on: wrapped row heights are matched across both panes.
    await click(page, 'toggle-wrap');
    await settle(page, 700);
    const wrapAlignment = await page.evaluate(() => {
      const l = document.querySelector('[data-testid="diff-pane-left"]');
      const r = document.querySelector('[data-testid="diff-pane-right"]');
      const lRow = l.querySelector('[data-row-index="19"]').getBoundingClientRect();
      const rRow = r.querySelector('[data-row-index="19"]').getBoundingClientRect();
      return { lHeight: lRow.height, rHeight: rRow.height, lw: l.clientWidth, rw: r.clientWidth, lsw: l.scrollWidth, rsw: r.scrollWidth };
    });
    assert.ok(wrapAlignment.lHeight > 40 && wrapAlignment.rHeight > 40, 'long rows wrap in both panes');
    assert.ok(Math.abs(wrapAlignment.lHeight - wrapAlignment.rHeight) <= 1, 'wrapped row heights match');
    assert.ok(Math.abs(wrapAlignment.lw - wrapAlignment.rw) <= 2, 'both panes remain visible side by side');
    assert.ok(wrapAlignment.lsw <= wrapAlignment.lw + 1, 'wrap mode has no horizontal overflow');
    await assertClean(ctx);
  } finally {
    await close(ctx);
  }
});

test('custom window chrome; fullscreen keeps actions without controls or brand', async () => {
  const ctx = await launch({ files: [fixtures.demoLeft, fixtures.demoRight] });
  const { app, page } = ctx;
  try {
    await waitForRows(page);
    await waitForBlocks(page);
    assert.equal(await countSel(page, `${sel('window-controls')} button`), 3);

    // Normal mode: controls, brand and actions share one row, in that order.
    const normal = await page.evaluate(() => {
      const tb = document.querySelector('[data-testid="titlebar"]').getBoundingClientRect();
      const main = document.querySelector('.app-main').getBoundingClientRect();
      const controls = document.querySelector('[data-testid="window-controls"]')?.getBoundingClientRect();
      const brand = document.querySelector('[data-testid="brand-name"]')?.getBoundingClientRect();
      const actions = document.querySelector('[data-testid="titlebar-actions"]')?.getBoundingClientRect();
      return {
        tbHeight: tb.height,
        mainTop: main.top,
        controls,
        brand,
        actions,
        brandMarks: document.querySelectorAll('[data-testid="brand-mark"]').length,
        brandNames: document.querySelectorAll('[data-testid="brand-name"]').length,
        actionsCount: document.querySelectorAll('[data-testid="titlebar-actions"] button').length,
        docLeft: document.querySelector('[data-testid="titlebar"] .titlebar-doc')?.getBoundingClientRect().left ?? -1,
      };
    });
    assert.ok(Math.abs(normal.tbHeight - 46) <= 1, 'normal titlebar height is 46px');
    assert.ok(Math.abs(normal.mainTop - 46) <= 1, 'main starts below the normal titlebar');
    assert.ok(normal.controls && normal.brand && normal.actions, 'controls, brand and actions render');
    assert.ok(normal.controls.left < normal.brand.left && normal.brand.right < normal.actions.left);
    assert.ok(normal.controls.right <= normal.docLeft + 1, 'brand/title follows controls in the same row');
    const center = (r) => r.top + r.height / 2;
    assert.ok(
      Math.abs(center(normal.controls) - center(normal.brand)) < 4 &&
        Math.abs(center(normal.actions) - center(normal.brand)) < 4,
      'controls, brand and actions are vertically aligned in one row',
    );
    assert.equal(normal.brandMarks, 1);
    assert.equal(normal.brandNames, 1);
    assert.ok(normal.actionsCount >= 5, 'normal mode exposes new/undo/redo/shortcuts/theme actions');

    // macOS only enters native fullscreen for an active window. If the desktop
    // session cannot focus the window, verify what we can and skip fullscreen.
    let focused = false;
    for (let attempt = 0; attempt < 4 && !focused; attempt += 1) {
      await page.waitForTimeout(250);
      focused = await app.evaluate(({ app: electronApp, BrowserWindow }) => {
        const win = BrowserWindow.getAllWindows()[0];
        if (!win.isFocused()) {
          win.show();
          win.focus();
          try {
            electronApp.focus({ steal: true });
          } catch {
            /* ignore */
          }
        }
        return win.isFocused();
      });
    }
    if (!focused) {
      console.log('    (skipping fullscreen assertions: desktop session cannot focus the window)');
      await assertClean(ctx);
      return;
    }

    // Let the window become truly active before asking macOS for a fullscreen
    // Space; a click that races activation can be ignored by the OS.
    await settle(page, 600);
    const waitForFullscreen = () =>
      waitFor(
        () => page.evaluate(() => document.querySelector('.app')?.getAttribute('data-fullscreen') === 'true'),
        { timeout: 8000, message: 'enter fullscreen' },
      ).catch(() => false);
    await click(page, 'window-toggle');
    let entered = await waitForFullscreen();
    if (!entered) {
      // One retry: make sure the window is focused again and click the green
      // button once more. Native fullscreen can occasionally be ignored while
      // the previous fullscreen Space is still animating out.
      const nativeFull = await app.evaluate(({ BrowserWindow }) =>
        Boolean(BrowserWindow.getAllWindows()[0]?.isFullScreen()),
      );
      if (nativeFull) {
        entered = await waitForFullscreen();
      } else {
        await app.evaluate(({ app: electronApp, BrowserWindow }) => {
          const win = BrowserWindow.getAllWindows()[0];
          win.show();
          win.focus();
          try {
            electronApp.focus({ steal: true });
          } catch {
            /* ignore */
          }
        });
        await settle(page, 500);
        await click(page, 'window-toggle');
        entered = await waitForFullscreen();
      }
    }
    if (!entered) {
      if (process.env.CI) {
        console.log('    (skipping fullscreen assertions: fullscreen unavailable in this CI runner)');
        await assertClean(ctx);
        return;
      }
      throw new Error('window did not enter fullscreen');
    }
    await settle(page, 900);

    const fsState = await page.evaluate(() => {
      const tb = document.querySelector('[data-testid="titlebar"]');
      const tbRect = tb.getBoundingClientRect();
      const main = document.querySelector('.app-main').getBoundingClientRect();
      const card = document.querySelector('.file-card')?.getBoundingClientRect();
      const actions = document.querySelector('[data-testid="titlebar-actions"]').getBoundingClientRect();
      const doc = tb.querySelector('.titlebar-doc')?.getBoundingClientRect();
      return {
        tbTop: tbRect.top,
        tbHeight: tbRect.height,
        tbText: tb.innerText,
        mainTop: main.top,
        cardTop: card?.top ?? -1,
        controls: document.querySelectorAll('[data-testid="window-controls"]').length,
        windowControlButtons: document.querySelectorAll('[data-testid="window-close"], [data-testid="window-minimize"], [data-testid="window-toggle"]').length,
        brandMarks: document.querySelectorAll('[data-testid="brand-mark"]').length,
        brandNames: document.querySelectorAll('[data-testid="brand-name"]').length,
        actionsCount: document.querySelectorAll('[data-testid="titlebar-actions"] button').length,
        exitButtons: document.querySelectorAll('[data-testid="exit-fullscreen"]').length,
        actions,
        docLeft: doc?.left ?? -1,
        vw: window.innerWidth,
      };
    });

    // Fullscreen: no traffic lights, no app icon/name, no reserved left slot —
    // but the action buttons stay reachable in a slim bar in the layout.
    assert.equal(fsState.controls, 0, 'fullscreen removes the close/minimize/maximize control group');
    assert.equal(fsState.windowControlButtons, 0, 'no window-control buttons remain in fullscreen');
    assert.equal(fsState.brandMarks, 0, 'fullscreen removes the app icon');
    assert.equal(fsState.brandNames, 0, 'fullscreen removes the app name');
    assert.ok(!fsState.tbText.includes('DiffCompare'), 'fullscreen titlebar shows no software name');
    assert.ok(fsState.tbText.includes('release-notes'), 'fullscreen keeps the comparison title');
    assert.ok(Math.abs(fsState.tbHeight - 38) <= 1, `fullscreen uses a slim 38px bar, got ${fsState.tbHeight}`);
    assert.ok(Math.abs(fsState.tbTop) <= 1, 'fullscreen bar stays at the top of the window');
    assert.ok(Math.abs(fsState.mainTop - 38) <= 1, 'content starts right below the slim fullscreen bar');
    assert.ok(fsState.cardTop >= 38, 'file cards are fully visible below the bar');
    assert.ok(fsState.actionsCount >= 6, 'new/undo/redo/shortcuts/theme/exit actions remain visible');
    assert.equal(fsState.exitButtons, 1, 'an explicit exit-fullscreen action is available');
    assert.ok(fsState.docLeft <= 30, `no reserved control slot on the left (doc title at ${fsState.docLeft})`);
    assert.ok(fsState.actions.right <= fsState.vw + 1, 'actions stay inside the window');
    await shot(page, 'fullscreen.png');

    // Actions stay live in fullscreen: toggling the theme works without leaving it.
    const themeBefore = await page.evaluate(() => document.documentElement.dataset.theme);
    await click(page, 'theme-toggle');
    await settle(page, 400);
    assert.notEqual(await page.evaluate(() => document.documentElement.dataset.theme), themeBefore);
    assert.equal(
      await page.evaluate(() => document.querySelector('.app')?.getAttribute('data-fullscreen')),
      'true',
      'using an action does not leave fullscreen',
    );
    await click(page, 'theme-toggle');
    await settle(page, 300);

    // Esc exits fullscreen and restores the normal one-row chrome.
    await page.keyboard.press('Escape');
    await waitFor(
      () => page.evaluate(() => document.querySelector('.app')?.getAttribute('data-fullscreen') === 'false'),
      { timeout: 6000, message: 'exit fullscreen' },
    );
    await settle(page, 700);
    const restored = await page.evaluate(() => {
      const tb = document.querySelector('[data-testid="titlebar"]').getBoundingClientRect();
      const main = document.querySelector('.app-main').getBoundingClientRect();
      return {
        tbTop: tb.top,
        tbHeight: tb.height,
        mainTop: main.top,
        controls: document.querySelectorAll('[data-testid="window-controls"] button').length,
        brandMarks: document.querySelectorAll('[data-testid="brand-mark"]').length,
        brandNames: document.querySelectorAll('[data-testid="brand-name"]').length,
      };
    });
    assert.ok(Math.abs(restored.tbTop) <= 1 && Math.abs(restored.tbHeight - 46) <= 1, 'normal titlebar returns');
    assert.ok(Math.abs(restored.mainTop - 46) <= 1, 'main content is pushed below the titlebar again');
    assert.equal(restored.controls, 3);
    assert.equal(restored.brandMarks, 1);
    assert.equal(restored.brandNames, 1);

    // Re-enter fullscreen and leave via the explicit button.
    await click(page, 'window-toggle');
    await waitFor(
      () => page.evaluate(() => document.querySelector('.app')?.getAttribute('data-fullscreen') === 'true'),
      { timeout: 7000, message: 'enter fullscreen again' },
    );
    await settle(page, 800);
    await click(page, 'exit-fullscreen');
    await waitFor(
      () => page.evaluate(() => document.querySelector('.app')?.getAttribute('data-fullscreen') === 'false'),
      { timeout: 6000, message: 'exit fullscreen via button' },
    );
    await settle(page, 700);
    assert.equal(await countSel(page, `${sel('window-controls')} button`), 3);
    await assertClean(ctx);
  } finally {
    await close(ctx);
  }
});

test('binary file is rejected with a friendly toast', async () => {
  const binaryPath = path.join(TMP, 'binary-blob.bin');
  const bytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52]);
  fs.writeFileSync(binaryPath, bytes);
  const ctx = await launch({ files: [binaryPath, fixtures.alpha] });
  const { page } = ctx;
  try {
    await waitFor(async () => {
      const toasts = (await page.locator(sel('toast')).allInnerTexts()).join(' ');
      return /二进制|无法|失败/.test(toasts);
    }, { message: 'binary rejection toast' });
    const toastText = (await page.locator(sel('toast')).allInnerTexts()).join(' ');
    assert.match(toastText, /二进制|无法|失败/);
    assert.ok((await text(page, 'file-card-right')).includes('alpha.txt'), 'valid side still opens');
    assert.ok((await count(page, 'waiting-state')) > 0, 'workspace waits for the failed side');
    await shot(page, 'binary-error.png');
    await assertClean(ctx);
  } finally {
    await close(ctx);
  }
});

/* -------------------------------------------------------------------------- */
/* Runner                                                                     */
/* -------------------------------------------------------------------------- */

async function main() {
  const grep = process.env.E2E_GREP?.trim();
  const selected = grep ? tests.filter((t) => t.name.includes(grep)) : tests;

  if (!process.env.E2E_SKIP_BUILD) {
    console.log('▸ Building app (vite + electron)…');
    execFileSync('npm', ['run', 'build'], { cwd: ROOT, env: cleanEnv(), stdio: 'inherit' });
  }

  console.log(`\nDiffCompare E2E — ${selected.length} test(s)\n`);
  let passed = 0;
  const failures = [];
  for (const [index, t] of selected.entries()) {
    const started = Date.now();
    console.log(`▸ [${index + 1}/${selected.length}] ${t.name}`);
    try {
      await t.fn();
      passed += 1;
      console.log(`  ✓ passed in ${((Date.now() - started) / 1000).toFixed(1)}s\n`);
    } catch (err) {
      failures.push({ name: t.name, err });
      console.error(`  ✗ FAILED: ${err?.stack || err}\n`);
    }
  }

  console.log(`Result: ${passed}/${selected.length} passed`);
  if (failures.length) {
    console.error('\nFailures:');
    for (const f of failures) console.error(`  - ${f.name}: ${f.err?.message || f.err}`);
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
