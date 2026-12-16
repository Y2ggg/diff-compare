# Changelog

All notable changes to DiffCompare are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/).

## Unreleased

### Added

- **Project website (GitHub Pages)** — a framework-free static site under `site/`, published at <https://y2ggg.github.io/diff-compare/>. It includes a landing page (feature bento, keyboard-accessible screenshot showcase, shortcut reference, download card) and an About page (project story, design principles, architecture, release timeline, FAQ), with dark/light themes and locally bundled Inter / JetBrains Mono subsets. `scripts/build-site.mjs` stages the E2E-owned `docs/screenshots/` into `_site/` at build time; `.github/workflows/pages.yml` deploys on `main`, CI assembles the site, and the repository About panel links to the published site.

## 1.2.0 — 2026-12-16

Direct in-place editing with real-time re-diff, and a fullscreen titlebar that keeps working actions instead of hiding everything.

### Changed

- **Edit directly in the comparison text — live** — every text line in both panes is now an always-editable text box; there is no edit button, no edit mode and no apply step. Click any line and type or paste: the diff rows, inline highlights, counts, overview marks and stats update immediately. `Enter` creates a new editable line, `Backspace` at a line start / `Delete` at a line end joins lines, and multiline paste is split into lines. A translucent highlight layer sits behind a transparent textarea so inline word/character highlighting and search hits remain visible while editing. IME composition is supported (the preedit is shown natively and committed text is diffed live).
- **Paste flow uses the live panes** — 「粘贴文本」 opens two blank, directly editable panes with the left one focused; no modal or "start comparison" action. Untouched pasted panes are clean; typing marks them unsaved and `⌘S` prompts for paths.
- **Trailing-newline editing** — documents ending in a newline expose an empty ghost line at the bottom, and empty documents expose line 1 at the top, so the final blank line can be typed into or merged naturally (`Backspace` removes the trailing newline; `Enter` adds it). The explicit EOF difference row remains for trailing-newline-only diffs.
- **Editing keeps the rich diff** — row alignment, filler rows, diff-only folding, search, merge/undo/save, encodings and exports all continue to work live. Editing while 「仅显示差异」 is on automatically switches back to the full view and restores focus, so a line never vanishes mid-keystroke.
- **Undo granularity** — consecutive keystrokes in the same pane coalesce into one undo step (about 1.2s idle window); merge, swap, undo/redo and open actions start fresh history. Titlebar undo works after leaving a text box; native undo inside a line remains available.
- **Fullscreen titlebar redesigned** — fullscreen no longer removes the whole top bar. Traffic lights and the app icon/name are not rendered at all (no reserved left-side control slot, no leftover brand), while the action buttons (new / undo / redo / shortcuts / theme) remain in a slim 38px bar together with the comparison title and a clear 「退出全屏」 button (`Esc` also exits). The bar stays in the layout, so content begins directly below it and actions never disappear.
- **Removed edit-related UI** — pencil edit buttons on file cards, the Edit → Edit Left/Right Text menu items, `edit-left`/`edit-right` commands, `InlineEditor`, the separate edit state, and the waiting-state edit button were removed; the shortcut sheet and status bar now point at direct editing (`点击文本直接修改`).
- **Status bar hint** — adds 「点击文本直接修改」 next to the row/difference stats.

### Fixed

- **Stale DOM value after Enter** — splitting a line used to leave the newline in the original textarea's DOM value; line editors now sync on every render and strip split content immediately, so later merges/carets stay correct.
- **Forward delete merge** — `Delete` at the end of a line now joins the next line (the previous guard compared against the single line's text instead of the document).
- **Iframe-safe text metrics** — the highlight overlay no longer changes font weight for active search hits, keeping glyph metrics identical to the transparent textarea so the caret stays aligned.

### Tests

- Unit suite expanded to **200 tests** (new `tests/unit/live-edit.test.ts` with 18 cases for line splitting, multiline/CRLF paste, ghost lines, caret mapping and Backspace/Delete line joins).
- E2E suite remains **15 tests**, now covering direct live editing (match merges a block live, keyboard typing, titlebar undo, dirty guards), pasted live panes, line split/merge, empty-document ghost line, trailing-newline editing, and the redesigned fullscreen titlebar (no controls/brand, actions remain usable, explicit exit and `Esc`). Screenshots regenerated; `inline-edit.png` → `live-edit.png`; `fullscreen-controls.png` removed.
- **200 unit / 15 E2E** pass.

## 1.1.0 — 2026-12-15

First public release: a calmer, more direct comparison workspace built around the principle "simple is best".

### Changed

- **Simplified welcome screen** — one clear focus: choose two files or paste text. Removed feature cards, mini diff previews and sample promotions; recent comparisons are only listed when they exist and can be cleared in one click.
- **Both file panes always visible** — the diff view now uses two fixed side-by-side scroll panes. When wrapping is off, each pane scrolls horizontally on its own with sticky, opaque line-number gutters; vertical scrolling is synchronized both ways and wrapped rows get matched heights so lines stay aligned. The right pane no longer gets pushed out of view by long lines.
- **Inline editing replaces modals** — clicking the pencil (or Edit → Edit Left/Right Text) turns both panes into line-numbered text areas right inside the comparison workspace. `⌘Enter` re-compares, `Esc` cancels; pasted text uses the same editor. The old edit/paste modal and its components were removed.
- **Custom title bar** — close/minimize/fullscreen controls, brand, comparison title and actions now share a single row, without reserving native traffic-light space. Fullscreen hides the entire bar (no placeholder, no leftover brand/controls); moving the pointer to the top edge reveals it over the content and `Esc` exits. Double-clicking the title bar toggles maximize.
- **Difference navigator defaults closed** — the comparison gets the full width by default; open the navigator from the toolbar or `⌘B`. The choice is remembered.
- **Clean first launch** — development runs use an isolated `DiffCompare Dev` profile (unless an explicit `--user-data-dir` is given), and the packaged app no longer ships pre-seeded history. Recent comparisons only come from files the user opened.
- **Smaller refinements** — welcome drop zone handles one or two files, recent history is capped at five entries with a clear-all action, gap placeholders are compact on the right pane, and the editor/toolbar chrome is quieter.

### Removed

- **"Sample comparison" feature** — removed from the welcome screen, menu, commands, status bar and bundled UI data. `examples/` remains in the repository as demo/test material for screenshots, CLI examples and regression tests only.

### Fixed

- **First block selection on double-file open** — opening two files in quick succession could let the intermediate one-sided render consume the selection intent, leaving no active difference. Intents are now queued before committing documents and only consumed once both documents and their diff are rendered.
- **Fullscreen title bar readability** — the revealed bar uses an opaque surface instead of translucent glass, so file cards no longer bleed through behind the brand and actions.
- **Dev/prod profile isolation** — E2E and probe launches with an explicit `--user-data-dir` are no longer overridden by the dev profile path; normal `npm run dev` sessions stay isolated.

### Tests

- Unit suite remains at **182 tests** (fixtures moved from removed `src/data/sample.ts` to `tests/fixtures/demoPair.ts`).
- E2E suite expanded from 13 to **15 tests**: fresh-profile history, custom window controls sharing the title bar row, fullscreen auto-hide/top reveal/`Esc` exit, fixed dual panes with independent horizontal scrolling, sticky gutters, synced vertical scroll and matched wrapped heights, inline editing (`Esc` cancel, click and `⌘↵` apply), pasted comparison, recent clear-all, and a deterministic double-file open. Regenerated all screenshots; removed obsolete editor-modal/nowrap/sidebar-collapsed captures.

## 1.0.0 — 2026-12-15

Initial implementation baseline (internal; superseded by 1.1.0 for public distribution).

### Added

- **Side-by-side comparison** with aligned line numbers, filler rows for missing lines, and word/character-level inline highlighting (English word & camelCase tokens, CJK per character).
- **Change blocks**: modified, deleted, inserted, and trailing-newline (EOF) differences; stats and similarity score.
- **Navigation**: previous/next difference, overview rail with viewport thumb, collapsible difference navigator, and "show differences only" with expandable collapsed gaps.
- **Merge workflow**: copy the current block to the left or right, undo/redo (with native text undo preserved inside inputs), unsaved-change guards, and save in place.
- **Encoding & line ending support**: UTF-8 (with/without BOM), UTF-16 LE/BE, GB18030/GBK, Big5, Shift_JIS, EUC-JP, EUC-KR and more via `jschardet` + `iconv-lite`; saving preserves the original encoding, BOM and EOL.
- **Dual-pane search** with case sensitivity toggle, match counter, inline highlight overlay, and auto-expansion of collapsed matches.
- **Editing & input**: single-side editor, dual-pane paste comparison, drag-and-drop, native open dialogs, CLI file arguments, and recent comparisons.
- **Exports**: self-contained, script-free HTML report (print-friendly) and standard Unified Diff (`.patch`) including `\ No newline at end of file`.
- **Desktop integration**: native Chinese application menu with shortcuts, macOS hidden-inset title bar, single-instance handling, macOS `open-file` support, and CLI forwarding.
- **Appearance & accessibility**: dark and light themes, code font zoom, keyboard shortcut sheet (`?`), focus-visible styles, ARIA labels, reduced-motion support.
- **Safety guards**: 10 MB file limit, binary-file detection with friendly errors, strict CSP in production, sandboxed preload bridge, context isolation and disabled Node integration in the renderer.
- **Tooling & docs**: Vite + esbuild build pipeline, macOS `.app` / `.zip` / `.dmg` packaging with ad-hoc re-signing, demo sample, HTML report generator, 182 Vitest unit tests, 13 Playwright Electron E2E tests, screenshots, design and contribution docs.

### Known limitations

- Prebuilt binaries target macOS arm64; other platforms are not yet tested.
- Text only — folders, images and other binary formats are intentionally out of scope.
- Files larger than 10 MB are rejected; very large files (tens of thousands of lines) have no virtual scrolling.
- Mixed line endings are normalized to the dominant EOL when a modified file is saved.
- Builds are ad-hoc signed, not notarized with an Apple Developer ID.
