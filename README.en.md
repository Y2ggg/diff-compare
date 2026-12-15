# DiffCompare

[简体中文](README.md) | English

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Platform: macOS arm64](https://img.shields.io/badge/platform-macOS%20arm64-lightgrey)](#download)
[![Tests: 182 unit + 15 E2E](https://img.shields.io/badge/tests-182%20unit%20%2B%2015%20E2E-brightgreen)](#testing)

> See every difference, clearly.

**DiffCompare** is a focused, native-feeling text comparison desktop app for macOS, inspired by tools like Beyond Compare. It does one thing well: open two texts, make their differences easy to read, let you update or merge them right where you see them, and write the result back without surprises.

> DiffCompare is an independent open-source project and is not affiliated with Scooter Software. See the [trademark note](README.md#声明).

![DiffCompare workspace (dark)](docs/screenshots/workspace-dark.png)

## Highlights

- **Both file panes always visible** — whether wrapping is on or off, the left and right panes stay fixed side by side. With wrap off, long lines scroll horizontally inside each pane while line numbers stay pinned; vertical scrolling is synchronized and rows stay aligned.
- **Edit directly inside the comparison** — click the pencil on a file card and both panes become editable text areas. `⌘Enter` re-compares, `Esc` cancels; no modal editor.
- **Line-aligned, word-level diff** — paired change lines, inline highlights for English words (with camelCase splitting) and CJK characters, plus added, removed, modified and trailing-newline differences.
- **Navigation built for long files** — previous/next difference, an overview rail, an optional difference navigator (closed by default), and a "differences only" mode whose collapsed gaps expand on demand.
- **A real merge workflow** — copy the current block to the left or right, undo/redo (native text undo still works inside inputs), unsaved-change guards, and save-in-place with the original encoding and line endings.
- **Encoding-aware** — detects UTF-8, UTF-16, GB18030/GBK, Big5, Shift_JIS and more; saving preserves the file's original encoding, BOM and EOL (LF/CRLF/CR).
- **Dual-pane search** — `⌘F` searches both sides, overlays highlights on inline diff segments, and expands collapsed matches automatically.
- **Shareable outputs** — export a self-contained, script-free HTML report (print-friendly) or a standard Unified Diff (`.patch`).
- **Calm welcome screen and custom window chrome** — the home screen keeps one clear focus (choose two files / paste text); custom window controls share a single row with the brand and actions. In fullscreen the entire title bar leaves the layout and only appears when the pointer touches the top edge.
- **Clean first launch** — no bundled sample comparison and no pre-seeded history. Recent comparisons come only from files you actually opened, and can be cleared in one click.
- **Local and private** — no telemetry, no network access at runtime, a 10 MB per-file cap, binary-file rejection and a strict CSP.

## Download

Grab the latest macOS arm64 build from **[GitHub Releases](../../releases/latest)**:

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

1. **Open two files** — click **选择两份文件** ("Choose two files"), drop two files onto the welcome drop zone (left, then right), or click **粘贴文本** ("Paste text") to open the inline editor with two pasted documents. Opening one side first is fine; the workspace waits for the other. Recent comparisons appear on the welcome screen with a clear-all button.
2. **Read the diff** — the left and right panes are fixed side by side. Red rows belong to the left side (removed/changed), green rows to the right side (added/changed); deeper inline segments mark word/character changes. Missing lines show as hatched filler rows. A trailing-newline-only change appears as a dedicated "end of file" row.
3. **Long lines and scrolling** — wrap is on by default, matching row heights across both panes. Turn wrap off to keep long lines on one line: each pane scrolls horizontally on its own with sticky line numbers while the other pane stays visible; vertical scrolling stays synchronized in either direction.
4. **Navigate** — use the previous/next controls, `⌥↑` / `⌥↓` (or `F7` / `Shift+F7`), the overview rail, or the difference navigator (closed by default; open with the toolbar button or `⌘B`). The active block shows quick copy buttons on the center seam.
5. **Merge** — "Copy to right" / "Copy to left" make the target side match the source side for the active block (including insertions and deletions). Undo/redo with `⌘Z` / `⌘⇧Z` or the title bar buttons.
6. **Edit in place** — click the pencil on either file card (or Edit → Edit Left/Right Text). Both panes become text areas; `⌘Enter` applies and re-compares, `Esc` cancels. Pasted text uses the same inline editor. Untitled/pasted documents prompt for a save location; files from disk are written back in their original encoding and EOL. Unsaved changes trigger a confirmation before leaving/replacing.
7. **Search** — `⌘F` searches both panes; `Aa` toggles case sensitivity; `Enter` / `Shift+Enter` step through matches; `Esc` closes.
8. **Show differences only** — collapses equal lines into expandable gaps; search jumps into collapsed regions automatically.
9. **Export** — the export menu offers a self-contained HTML report or a Unified Diff `.patch` (identical files produce no empty patch; a friendly notice is shown instead).

Options in the toolbar: **differences only**, **ignore case**, **ignore whitespace** (trim ends and collapse runs to one space), and **wrap** (on by default).

### Window controls and fullscreen

- The custom title bar places close/minimize/fullscreen buttons, the brand, the comparison title and the action buttons on one row; there is no reserved native traffic-light gap.
- On macOS the green button enters/exits fullscreen (maximize on other platforms). Double-clicking the title bar toggles maximize/restore.
- In fullscreen the whole title bar is removed from the layout (no blank placeholder, no brand or buttons left behind); moving the pointer to the top edge reveals it over the content, moving away hides it again, and `Esc` exits fullscreen when no dialog/search/edit session is active.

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
| Undo / redo | `⌘Z` / `⌘⇧Z` (native text undo inside the inline editor) |
| Apply edit / start comparison | `⌘↵` |
| Cancel edit / close search / exit fullscreen | `Esc` |
| Zoom in / out / reset code font | `⌘=` / `⌘-` / `⌘0` |
| New comparison | `⌘N` |
| Toggle difference list | `⌘B` |
| Export HTML report | `⌘⇧E` (or menu / export menu) |
| Shortcut sheet | `?` (when not typing) |

## Screenshots

| Welcome (light) | Welcome (dark) |
| --- | --- |
| ![Welcome light](docs/screenshots/welcome-light.png) | ![Welcome dark](docs/screenshots/welcome-dark.png) |

| Workspace (dark) | Inline editing |
| --- | --- |
| ![Workspace dark](docs/screenshots/workspace-dark.png) | ![Inline editing](docs/screenshots/inline-edit.png) |

| Long lines, wrap off: fixed panes + independent horizontal scroll | Differences only |
| --- | --- |
| ![Dual panes no wrap](docs/screenshots/dual-panes-nowrap.png) | ![Differences only](docs/screenshots/diff-only.png) |

| Search | Trailing newline difference |
| --- | --- |
| ![Search](docs/screenshots/search.png) | ![EOF newline difference](docs/screenshots/eof-newline.png) |

| Fullscreen (title bar hidden) | Title bar revealed at the top edge |
| --- | --- |
| ![Fullscreen](docs/screenshots/fullscreen.png) | ![Fullscreen title bar](docs/screenshots/fullscreen-controls.png) |

| Difference navigator (optional) | Unsaved changes confirmation |
| --- | --- |
| ![Difference navigator](docs/screenshots/workspace-sidebar.png) | ![Confirm dialog](docs/screenshots/confirm-dialog.png) |

More screenshots (identical state, ignore options, GBK/CRLF save, save-all, export menu, shortcut sheet, single-side waiting, compact window, binary error) are in [`docs/screenshots/`](docs/screenshots/).

## Architecture

```
electron/        Electron main process, preload bridge, native menus, window controls, encoding helpers
src/lib/         Pure diff engine: alignment, inline diff, merge, Unified Diff, HTML report
src/ui/          React UI, state, hooks, components, inline editor, dual-pane diff view and styles
src/shared/      Shared contracts and model types (renderer ↔ preload ↔ main)
src/platform.ts  Renderer platform facade (Electron bridge + browser fallback)
src/styles/      Design tokens and global base styles
scripts/         Build, dev, start and packaging scripts
tests/unit/      Vitest unit tests (diff engine, reports, encoding)
tests/fixtures/  Shared unit-test fixtures (the demo pair from examples/)
tests/e2e/       Playwright + Electron end-to-end suite and fixtures
docs/            Design notes, release guide and generated screenshots
examples/        Demo texts for screenshots, CLI examples and tests (not an in-app feature)
build/           App icon assets
licenses/        Third-party license texts
```

- **Diff view**: `DiffTable` renders two fixed scroll panes sharing one aligned row model. Vertical scrolling syncs both ways (`scrollTop`); navigation, search, overview and merge requests move both panes together. Horizontal scroll is per pane when wrap is off; line-number gutters are `position: sticky; left: 0` with opaque row tints so text never shows through. In wrap mode, matching rows are measured and given a common `min-height`.
- **Line diff**: jsdiff's Myers `diffArrays` over normalized line keys. Inside each change block, deleted and inserted lines are aligned by character-bigram similarity (monotonic DP for small/medium blocks, bounded-lookahead greedy for large ones). Paired lines become "modified" rows with token-level inline highlighting; surplus lines remain added/deleted. Trailing-newline differences are a separate block.
- **Inline editor**: `EditingState` tracks source (`edit` / `paste`), both drafts and focus side; `InlineEditor` renders two line-numbered text areas. Applying normalizes text to LF, keeps each document's original EOL/encoding for edits, records a single undo snapshot, and re-runs the diff. Paste creates two untitled docs and enters the same editor; cancelling returns to the welcome screen.
- **Merging**: `applyBlockCopy` replaces/inserts/deletes target lines for the active block while preserving encoding/EOL; EOF blocks update the target's trailing newline. Copying with freshly computed blocks converges deterministically.
- **Exports**: Unified Diff has its own newline-aware line diff with GNU-compatible hunks and `\ No newline at end of file` markers; the HTML report is escaped, script-free and self-contained.
- **Window chrome**: The window is frameless; the renderer draws the close/minimize/fullscreen buttons and main validates window IPC against an allowlist. Main broadcasts fullscreen/maximized/focus changes. In fullscreen the title bar is fixed out of flow with `translateY(-101%)` and revealed when the pointer enters the top 6px; `Esc` exits when idle. Development runs use an isolated `DiffCompare Dev` profile unless `--user-data-dir` is passed, so test history never leaks into a first production launch.
- **Desktop**: The renderer has no Node access; all file operations go through validated IPC in main (`contextIsolation`, sandboxed preload, strict production CSP). Undo/redo and copy-to-side use display-only menu accelerators on macOS so native text undo inside inputs is preserved, while application-level undo still works on `⌘Z` outside inputs.
- **Encoding**: BOM → strict UTF-8 → `jschardet` + `iconv-lite`; save re-encodes with the document's original encoding, BOM and EOL. 10 MB cap and binary rejection live in the main process.

See [`docs/DESIGN.md`](docs/DESIGN.md) for the full design, invariants, trade-offs and extension points. (The design doc is currently in Chinese.)

## Testing

```bash
npm run typecheck     # tsc --noEmit
npm test              # 182 Vitest unit tests
npm run test:e2e      # 15 Playwright + Electron E2E tests; refreshes docs/screenshots
npm run build
npm run package
```

CI (`.github/workflows/ci.yml`) runs typecheck, unit tests and build on Ubuntu, and the Electron E2E suite on a macOS runner (screenshots uploaded as artifacts). E2E tests require a macOS session capable of opening Electron windows; set `E2E_SKIP_BUILD=1` to reuse a build or `E2E_GREP=...` to run a subset.

Coverage includes: diff alignment and inline tokenization, randomized invariants, copy convergence, Unified Diff round-trips, HTML escaping, encoding round-trips; blank welcome screen and clean first run, custom window controls sharing the title bar row, themes and responsive layouts, dual-pane geometry with long-line independent horizontal scrolling, sticky gutters, synchronized vertical scroll and matched wrapped heights, navigation, merging, undo/redo (buttons and shortcuts), ignore options, differences-only and gap expansion, dual-pane search, inline editing (`Esc` cancel, click and `⌘↵` apply), unsaved-change guards, pasted comparison, GBK+CRLF save-in-place, batch save-as, EOF newline differences, HTML/patch exports, native open dialogs and menus, recent comparisons and clear-all, drag-and-drop, single-side/swap flow, `?` shortcuts, Alt navigation, fullscreen auto-hide/top reveal/`Esc` exit, and binary-file rejection.

## Contributing and docs

- [CONTRIBUTING.md](CONTRIBUTING.md) — development setup, tests, conventions and PR process
- [docs/DESIGN.md](docs/DESIGN.md) — product and engineering design
- [docs/RELEASING.md](docs/RELEASING.md) — versioning, packaging, signing, publishing and repository setup
- [SECURITY.md](SECURITY.md) — how to report vulnerabilities privately
- [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) — community guidelines
- [CHANGELOG.md](CHANGELOG.md) — release history
- [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) — bundled components and font licenses

The README, UI and most docs are written in Chinese; English contributions to docs are welcome.

## Known limitations

- Prebuilt binaries and automated E2E coverage target **macOS arm64**; Windows/Linux are untested. The code uses cross-platform Electron/web APIs, but custom chrome, fullscreen behavior and menus are macOS-focused.
- Text only — folders, images and binary formats are intentionally out of scope. Files over 10 MB are rejected; very large files have no row virtualization.
- Mixed line endings are saved with the dominant EOL once a file is modified.
- "Ignore whitespace" trims ends and collapses runs; it is not "remove all whitespace".
- English inline highlighting is word-level (with camelCase splitting), not sub-word character-level; CJK is per character.
- Inline editing is a deliberate "enter edit mode, modify, re-compare" workflow rather than a live rich editor; the text areas do not wrap and scroll horizontally for long lines.
- Builds are ad-hoc signed, not notarized. `release/`, `dist/` and `dist-electron/` are not committed; distribute binaries via Releases.

## License

[MIT](LICENSE). Third-party components and fonts are covered by their own licenses — see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) and [`licenses/`](licenses/); `npm run package` copies these notices into the app bundle.

**Trademark note:** Beyond Compare is a trademark of Scooter Software, Inc. DiffCompare is an independent project with no affiliation or endorsement. Other product names and trademarks belong to their respective owners.
