# Changelog

All notable changes to DiffCompare are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/).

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

