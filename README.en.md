# DiffCompare

[简体中文](README.md) | English

[![CI](https://github.com/Y2ggg/diff-compare/actions/workflows/ci.yml/badge.svg)](https://github.com/Y2ggg/diff-compare/actions/workflows/ci.yml)
[![Website](https://img.shields.io/badge/website-y2ggg.github.io%2Fdiff--compare-7aa2f7)](https://y2ggg.github.io/diff-compare/)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Platform: macOS arm64](https://img.shields.io/badge/platform-macOS%20arm64-lightgrey)](#download)
[![Tests: 200 unit + 15 E2E](https://img.shields.io/badge/tests-200%20unit%20%2B%2015%20E2E-brightgreen)](#testing)

> See every difference, clearly.

**DiffCompare** is a focused, native-feeling text comparison desktop app for macOS, inspired by tools like Beyond Compare. It does one thing well: open two texts, make their differences easy to read, let you update or merge them right where you see them, and write the result back without surprises.

> DiffCompare is an independent open-source project and is not affiliated with Scooter Software. See the [trademark note](README.md#声明).

**Website:** [y2ggg.github.io/diff-compare](https://y2ggg.github.io/diff-compare/) · [About](https://y2ggg.github.io/diff-compare/about.html)

![DiffCompare workspace (dark)](docs/screenshots/workspace-dark.png)

## Highlights

- **Both file panes always visible** — whether wrapping is on or off, the left and right panes stay fixed side by side. With wrap off, long lines scroll horizontally inside each pane while line numbers stay pinned; vertical scrolling is synchronized and rows stay aligned.
- **Edit the text itself, live** — every text line in both panes is an editable text box: no edit button, no modal, no apply step. Click any line and type or paste; rows, inline highlights, counts, overview marks and stats update in real time.
- **Line-aligned, word-level diff** — paired change lines, inline highlights for English words (with camelCase splitting) and CJK characters, plus added, removed, modified and trailing-newline differences.
- **Navigation built for long files** — previous/next difference, an overview rail, an optional difference navigator (closed by default), and a "differences only" mode whose collapsed gaps expand on demand.
- **A real merge workflow** — copy the current block to the left or right, undo/redo (native text undo still works inside inputs), unsaved-change guards, and save-in-place with the original encoding and line endings.
- **Encoding-aware** — detects UTF-8, UTF-16, GB18030/GBK, Big5, Shift_JIS and more; saving preserves the file's original encoding, BOM and EOL (LF/CRLF/CR).
- **Dual-pane search** — `⌘F` searches both sides, overlays highlights on inline diff segments, and expands collapsed matches automatically.
- **Shareable outputs** — export a self-contained, script-free HTML report (print-friendly) or a standard Unified Diff (`.patch`).
- **Calm welcome screen and custom window chrome** — the home screen keeps one clear focus (choose two files / paste text); in normal mode custom window controls, brand, file title and actions share one row. In fullscreen the close/minimize/maximize group and the app icon/name are not rendered at all, while the action buttons (new / undo / redo / shortcuts / theme) stay available in a slim 38px bar with an explicit exit-fullscreen button.
- **Clean first launch** — no bundled sample comparison and no pre-seeded history. Recent comparisons come only from files you actually opened, and can be cleared in one click.
- **Local and private** — no telemetry, no network access at runtime, a 10 MB per-file cap, binary-file rejection and a strict CSP.

## Download

Grab the latest macOS arm64 build from **[GitHub Releases](https://github.com/Y2ggg/diff-compare/releases/latest)**:

- `DiffCompare-<version>-macOS-arm64.dmg` — mount and drag DiffCompare into Applications
- `DiffCompare-<version>-macOS-arm64.zip` — extract with Finder/Archive Utility (or `ditto -x -k <zip> <dir>`) and double-click `DiffCompare.app`; CLI `unzip` may drop extended attributes and break the signature seal
- `SHA256SUMS` — verify downloads with `shasum -a 256 -c SHA256SUMS`

On first launch you'll see a clean welcome screen: choose two files, drop them into the window, or click **粘贴文本** ("Paste text") to type directly into the comparison editor. There is no bundled "sample comparison" feature; the files under `examples/` are only used for documentation screenshots, CLI demos and tests.

> Builds are ad-hoc signed (valid bundle seal) but not notarized. They launch locally; when copied to another Mac, Gatekeeper may require right-click → Open or `xattr -dr com.apple.quarantine /path/to/DiffCompare.app`. See [docs/RELEASING.md](docs/RELEASING.md) for Developer ID signing and notarization.

## Run from source

Requires Node.js ≥ 22.12 (developed on Node 26; `.nvmrc` pins Node 22). Dependencies are pinned by `package-lock.json`.

```bash
npm ci
# If Electron's binary download is slow:
# ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/ npm ci
npm run dev        # Vite + Electron dev mode (port 5299; override with DIFFCOMPARE_DEV_PORT)
npm start          # Build, then launch Electron
npm run dev:web    # Preview the renderer in a regular browser
npm run package    # Build .app, .zip, .dmg and SHA256SUMS under release/
```

If your shell sets `ELECTRON_RUN_AS_NODE=1`, the project scripts strip it automatically for Electron launches.

## Using DiffCompare

The UI copy is in Chinese. A quick guide to the workflow:

1. **Open two files** — click **选择两份文件** ("Choose two files"), drop two files onto the welcome drop zone (left, then right), or click **粘贴文本** ("Paste text") to open two blank, directly editable panes with the left one focused. Opening one side first is fine; the workspace waits for the other. Recent comparisons appear on the welcome screen with a clear-all button.
2. **Read the diff** — the left and right panes are fixed side by side. Red rows belong to the left side (removed/changed), green rows to the right side (added/changed); deeper inline segments mark word/character changes. Missing lines show as hatched filler rows. A trailing-newline-only change appears as a dedicated "end of file" row.
3. **Long lines and scrolling** — wrap is on by default, matching row heights across both panes. Turn wrap off to keep long lines on one line: each pane scrolls horizontally on its own with sticky line numbers while the other pane stays visible; vertical scrolling stays synchronized in either direction.
4. **Navigate** — use the previous/next controls, `⌥↑` / `⌥↓` (or `F7` / `Shift+F7`), the overview rail, or the difference navigator (closed by default; open with the toolbar button or `⌘B`). The active block shows quick copy buttons on the center seam.
5. **Merge** — "Copy to right" / "Copy to left" make the target side match the source side for the active block (including insertions and deletions). Undo/redo with `⌘Z` / `⌘⇧Z` or the title bar buttons.
6. **Edit live, directly in the text** — every text line in both panes is a text box; there is no edit button, edit mode or apply step. Click any line and type or paste: rows, inline highlights, counts, overview marks and stats re-diff immediately. `Enter` splits a line, `Backspace` at a line start / `Delete` at a line end joins lines, and multiline paste is split into lines. A trailing-newline file exposes an editable ghost line at the bottom (an empty document exposes line 1 at the top), so the final blank line can be edited naturally. Editing while "differences only" is on switches back to the full view and keeps the caret. Untitled/pasted documents prompt for a save location; files from disk are written back in their original encoding and EOL. Unsaved changes trigger a confirmation before leaving/replacing.
7. **Search** — `⌘F` searches both panes; `Aa` toggles case sensitivity; `Enter` / `Shift+Enter` step through matches; `Esc` closes.
8. **Show differences only** — collapses equal lines into expandable gaps; search jumps into collapsed regions automatically.
9. **Export** — the export menu offers a self-contained HTML report or a Unified Diff `.patch` (identical files produce no empty patch; a friendly notice is shown instead).

Options in the toolbar: **differences only**, **ignore case**, **ignore whitespace** (trim ends and collapse runs to one space), and **wrap** (on by default).

### Window controls and fullscreen

- **Normal mode**: custom close/minimize/fullscreen buttons, the brand icon and "DiffCompare", the comparison title and the action buttons share one row; no native traffic-light gap is reserved.
- On macOS the green button enters fullscreen (maximize on other platforms). Double-clicking the title bar toggles maximize/restore. The View menu can toggle fullscreen too.
- **Fullscreen**: the close/minimize/maximize control group is **not rendered at all** (no reserved left slot), and neither the app icon nor the software name is rendered — only the current comparison title remains on the left. The action buttons (new, undo, redo, shortcuts, theme) stay visible and usable in a slim 38px bar, with an explicit 「退出全屏」 button on the right. The bar remains in the layout, so content starts right below it and file cards are never covered. Press `Esc` or click the button to leave fullscreen.

### Keyboard shortcuts

On macOS use `⌘` / `⌥`; the in-app shortcut sheet (`?`) lists everything.

| Action | Shortcut |
| --- | --- |
| Open left / right file | `⌘O` / `⌘⇧O` |
| Save all changes | `⌘S` |
| Find | `⌘F` |
| Previous / next difference | `⌥↑` / `⌥↓`, or `⇧F7` / `F7` |
| Copy to left / right | `⌘⌥←` / `⌘⌥→` |
| Swap sides | `⌘⇧X` |
| Differences only | `⌘⇧D` |
| Toggle wrap | `⌘⌥W` |
| Undo / redo | `⌘Z` / `⌘⇧Z` (native text undo inside a line; titlebar buttons after leaving the field) |
| Close search / close dialog / exit fullscreen | `Esc` |
| Edit the current line | Click the text and type; `Enter` splits, `Backspace` / `Delete` joins lines |
| Zoom in / out / reset code font | `⌘=` / `⌘-` / `⌘0` |
| New comparison | `⌘N` |
| Toggle difference list | `⌘B` |
| Export HTML report | `⌘⇧E` (or menu / export menu) |
| Shortcut sheet | `?` (when not typing) |

## Screenshots

| Welcome (light) | Welcome (dark) |
| --- | --- |
| ![Welcome light](docs/screenshots/welcome-light.png) | ![Welcome dark](docs/screenshots/welcome-dark.png) |

| Workspace (dark) | Editing the text directly, live diff |
| --- | --- |
| ![Workspace dark](docs/screenshots/workspace-dark.png) | ![Direct live editing](docs/screenshots/live-edit.png) |

| Long lines, wrap off: fixed panes + independent horizontal scroll | Differences only |
| --- | --- |
| ![Dual panes no wrap](docs/screenshots/dual-panes-nowrap.png) | ![Differences only](docs/screenshots/diff-only.png) |

| Search | Trailing newline difference |
| --- | --- |
| ![Search](docs/screenshots/search.png) | ![EOF newline difference](docs/screenshots/eof-newline.png) |

| Fullscreen: buttons and app name removed, actions and exit kept | Difference navigator (optional) |
| --- | --- |
| ![Fullscreen](docs/screenshots/fullscreen.png) | ![Difference navigator](docs/screenshots/workspace-sidebar.png) |

More screenshots (identical state, ignore options, unsaved confirmation, GBK/CRLF save, save-all, export menu, shortcut sheet, single-side waiting, compact window, binary error) are in [`docs/screenshots/`](docs/screenshots/).

## Architecture

```
electron/        Electron main process, preload bridge, native menus, window controls, encoding helpers
src/lib/         Pure diff engine: alignment, inline diff, merge, Unified Diff, HTML report
src/ui/          React UI, state, hooks, components, directly editable dual-pane diff view and styles
src/shared/      Shared contracts and model types (renderer ↔ preload ↔ main)
src/platform.ts  Renderer platform facade (Electron bridge + browser fallback)
src/styles/      Design tokens and global base styles
scripts/         Build, dev, start, packaging and website assembly scripts
tests/unit/      Vitest unit tests (diff engine, reports, encoding, line-edit helpers)
tests/fixtures/  Shared unit-test fixtures (the demo pair from examples/)
tests/e2e/       Playwright + Electron end-to-end suite and fixtures
docs/            Design notes, release guide and generated screenshots
site/            Static GitHub Pages website (home, about, local fonts and brand assets)
examples/        Demo texts for screenshots, CLI examples and tests (not an in-app feature)
build/           App icon assets
licenses/        Third-party license texts
```

- **Diff view**: `DiffTable` renders two fixed scroll panes sharing one aligned row model. Vertical scrolling syncs both ways (`scrollTop`); navigation, search, overview and merge requests move both panes together. Horizontal scroll is per pane when wrap is off; line-number gutters are `position: sticky; left: 0` with opaque row tints so text never shows through. In wrap mode, matching rows are measured and given a common `min-height`.
- **Line diff**: jsdiff's Myers `diffArrays` over normalized line keys. Inside each change block, deleted and inserted lines are aligned by character-bigram similarity (monotonic DP for small/medium blocks, bounded-lookahead greedy for large ones). Paired lines become "modified" rows with token-level inline highlighting; surplus lines remain added/deleted. Trailing-newline differences are a separate block.
- **Direct live editing**: every diff text line stacks a pointer-transparent highlight layer under a transparent-text textarea, so caret, selection, paste and IME behave natively while inline highlights and search hits re-render live. Rows are keyed by document line number; after realignment, line splits/merges or ghost-line transitions, a layout effect restores focus and selection. Documents are edited through editor-line helpers (`src/ui/utils/liveEdit.ts`): trailing newlines and empty documents expose an editable ghost line, `Enter` splits, `Backspace`/`Delete` join lines, and text updates commit immediately with a debounced undo snapshot. `diffOnly` exits automatically on first focus so the edited row cannot vanish.
- **Merging**: `applyBlockCopy` replaces/inserts/deletes target lines for the active block while preserving encoding/EOL; EOF blocks update the target's trailing newline. Copying with freshly computed blocks converges deterministically.
- **Exports**: Unified Diff has its own newline-aware line diff with GNU-compatible hunks and `\ No newline at end of file` markers; the HTML report is escaped, script-free and self-contained.
- **Window chrome**: The window is frameless; the renderer draws the close/minimize/fullscreen buttons in normal mode and main validates window IPC against an allowlist. Main broadcasts fullscreen/maximized/focus changes. In fullscreen the title bar stays in flow at 38px but conditionally renders no control group, no brand icon and no software name; the action buttons and an explicit exit-fullscreen button remain, and `Esc` exits when idle. Development runs use an isolated `DiffCompare Dev` profile unless `--user-data-dir` is passed, so test history never leaks into a first production launch.
- **Desktop**: The renderer has no Node access; all file operations go through validated IPC in main (`contextIsolation`, sandboxed preload, strict production CSP). Undo/redo and copy-to-side use display-only menu accelerators on macOS so native text undo inside inputs is preserved, while application-level undo still works on `⌘Z` outside inputs.
- **Encoding**: BOM → strict UTF-8 → `jschardet` + `iconv-lite`; save re-encodes with the document's original encoding, BOM and EOL. 10 MB cap and binary rejection live in the main process.

See [`docs/DESIGN.md`](docs/DESIGN.md) for the full design, invariants, trade-offs and extension points. (The design doc is currently in Chinese.)

## Testing

```bash
npm run typecheck     # tsc --noEmit
npm test              # 200 Vitest unit tests
npm run test:e2e      # 15 Playwright + Electron E2E tests; refreshes docs/screenshots
npm run build
npm run package
```

CI (`.github/workflows/ci.yml`) runs typecheck, unit tests, the build and `npm run site:build` on Ubuntu, and the Electron E2E suite on a macOS runner (screenshots uploaded as artifacts). The website is built and deployed to GitHub Pages from `main` by `.github/workflows/pages.yml`. E2E tests require a macOS session capable of opening Electron windows; set `E2E_SKIP_BUILD=1` to reuse a build or `E2E_GREP=...` to run a subset.

Coverage includes: diff alignment and inline tokenization, randomized invariants, copy convergence, Unified Diff round-trips, HTML escaping, encoding round-trips, and 18 live-edit helper cases (line splits, multiline/CRLF paste, ghost lines, caret mapping, Backspace/Delete joins); blank welcome screen and clean first run, custom window controls sharing the title bar row, themes and responsive layouts, dual-pane geometry with long-line independent horizontal scrolling, sticky gutters, synchronized vertical scroll and matched wrapped heights, navigation, merging, undo/redo (buttons and shortcuts), ignore options, differences-only and gap expansion, dual-pane search, direct live editing (typing, live block merge, titlebar undo, unsaved guards), pasted live panes, line split/merge, ghost/trailing-newline editing, GBK+CRLF save-in-place, batch save-as, EOF newline differences, HTML/patch exports, native open dialogs and menus, recent comparisons and clear-all, drag-and-drop, single-side/swap flow, `?` shortcuts, Alt navigation, the slim fullscreen bar (no controls/brand, working actions, explicit and `Esc` exit), and binary-file rejection. The fullscreen assertions require a desktop session that can focus the window; otherwise only the fullscreen sub-assertions are skipped with a logged note.

## Website

The project website is a static, framework-free site under [`site/`](site), published with GitHub Pages:

- Home: <https://y2ggg.github.io/diff-compare/>
- About: <https://y2ggg.github.io/diff-compare/about.html>
- Local preview: `npm run site:preview` (assembles `_site/` and serves <http://localhost:4173/>)

At build time `scripts/build-site.mjs` stages the E2E-owned `docs/screenshots/` into the output, so screenshots are reused rather than duplicated in the repository. Version numbers, direct asset URLs and test counts in the site copy are updated by hand when a release changes them. See [docs/RELEASING.md](docs/RELEASING.md#website-github-pages) for Pages setup and maintenance. The website copy is in Chinese.

## Contributing and docs

- [CONTRIBUTING.md](CONTRIBUTING.md) — development setup, tests, conventions and PR process
- [docs/DESIGN.md](docs/DESIGN.md) — product and engineering design
- [docs/RELEASING.md](docs/RELEASING.md) — versioning, packaging, signing, publishing, the website and repository setup
- [SECURITY.md](SECURITY.md) — how to report vulnerabilities privately
- [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) — community guidelines
- [CHANGELOG.md](CHANGELOG.md) — release history
- [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) — bundled components and font licenses

The README, UI, website and most docs are written in Chinese; English contributions to docs are welcome.

## Known limitations

- Prebuilt binaries and automated E2E coverage target **macOS arm64**; Windows/Linux are untested. The code uses cross-platform Electron/web APIs, but custom chrome, fullscreen behavior and menus are macOS-focused.
- Text only — folders, images and binary formats are intentionally out of scope. Files over 10 MB are rejected; very large files have no row virtualization.
- Mixed line endings are saved with the dominant EOL once a file is modified.
- "Ignore whitespace" trims ends and collapses runs; it is not "remove all whitespace".
- English inline highlighting is word-level (with camelCase splitting), not sub-word character-level; CJK is per character.
- Editing is line-based: single-line selection, `Enter` split, `Backspace`/`Delete` joins, multiline paste and IME are supported, but cross-line mouse selection is not; this is not a rich-text or syntax-highlighting editor. Very large files re-diff synchronously on every edit and may feel slow.
- Clicking text while "differences only" is on exits that mode first, so an edited row never disappears mid-typing.
- Builds are ad-hoc signed, not notarized. `release/`, `dist/` and `dist-electron/` are not committed; distribute binaries via Releases.

## License

[MIT](LICENSE). Third-party components and fonts are covered by their own licenses — see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) and [`licenses/`](licenses/); `npm run package` copies these notices into the app bundle.

**Trademark note:** Beyond Compare is a trademark of Scooter Software, Inc. DiffCompare is an independent project with no affiliation or endorsement. Other product names and trademarks belong to their respective owners.
