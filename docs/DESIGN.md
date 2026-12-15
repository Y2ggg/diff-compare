# DiffCompare Design Notes

This document describes how DiffCompare is put together: the product shape, the diff model, the desktop architecture and the decisions behind them. It is aimed at contributors who want to change behavior or extend the app.

## 1. Product scope

DiffCompare is a **text comparison desktop tool**: open two texts, see their differences clearly, merge individual changes, save the result. It is intentionally narrow.

**Goals**

- Fast, clear, line-aligned comparison with word/character-level inline highlighting.
- Both file panes always visible side by side; long lines never push the right file out of view.
- Comfortable navigation for long documents: difference blocks, overview rail, optional navigator, diff-only mode, dual-pane search.
- Direct editing and merging right in the comparison area: inline editor, copy a block to either side, undo/redo, save in place, preserve the original encoding and line endings.
- A calm, focused interface: a minimal welcome screen, a difference navigator that starts closed, and a custom title bar with native-feeling window controls and a distraction-free fullscreen mode.
- Honest handling of files: encoding detection, binary rejection, size limits, no telemetry or network access, and a clean first launch with no bundled sample or pre-seeded history.

**Non-goals**

- Folder / directory comparison, three-way merge, binary or image comparison, multi-tab sessions, cloud sync.
- Full text-editor features (syntax highlighting, LSP, plugins). Text can be edited directly in a line-numbered inline editor, but this is not a general IDE.
- Bundled sample content or demo data inside the product. `examples/` is repository material for docs, CLI demos and tests only.

## 2. Information architecture

```
┌ Titlebar (46px): close/minimize/fullscreen · brand · comparison title · new / undo / redo / shortcuts / theme ┐
│ main: Welcome (no documents)  or  Workspace (at least one side loaded)                                           │
│       Workspace: FileBar → (Toolbar + Diff stage + optional Navigator) or InlineEditor                         │
└ Statusbar (30px): file line count · differences · similarity · zoom                                            ┘
```

### Welcome

Shown when neither side is loaded. Deliberately minimal: brand mark, value proposition, two primary actions (choose two files / paste text), one drop zone for one or two files, recent comparisons when they exist (with clear-all), and a small privacy note. There is no sample comparison, no decorative diff preview, and no feature grid. A fresh profile shows only the actions and drop zone.

### Workspace

At least one document loaded.

- **File cards** align with the two panes. Each card shows name, path/source, encoding, EOL, line count, size, dirty state, and actions (open/replace, edit, save). A circular swap button sits between them. If only one side is loaded, the empty card and the main area invite the user to add the other side.
- **Toolbar**: previous/next difference and counter, copy to left/right, four view options (diff-only, ignore case, ignore whitespace, wrap), navigator toggle, export menu.
- **Diff stage**: two fixed side-by-side scroll panes in `DiffTable`, an overview rail with block marks and a viewport thumb, and an optional difference navigator. The navigator defaults **closed** so the comparison uses the full width; the user's toggle is remembered.
- **Inline editor**: when editing (pencil, menu, waiting/empty actions, or pasted text), the toolbar/diff stage are replaced by two line-numbered text areas inside the comparison workspace, with a compact edit bar (cancel / apply). There is no edit or paste modal.
- **Modals**: only confirmation (unsaved changes / discard edit) and the keyboard shortcut sheet.
- **Toasts**: success/error/info, auto-dismiss, deduplicated by message.

## 3. Diff model

The engine lives in `src/lib/` and is pure TypeScript with no DOM or Electron dependencies.

### Text and lines

Texts are normalized to LF before comparison. A text is split into lines plus a trailing-newline flag:

| Text | Lines | Trailing newline |
| --- | --- | --- |
| `""` | `[]` | false |
| `"a"` | `["a"]` | false |
| `"a\n"` | `["a"]` | true |
| `"\n"` | `[""]` | true |
| `"a\n\n"` | `["a", ""]` | true |

`countLines` follows the same convention (empty text = 0; trailing newline does not create an extra line).

### Line diff and alignment

1. Run jsdiff's Myers `diffArrays` over normalized line keys. Normalization is driven by `ignoreCase` (`toLowerCase`) and `ignoreWhitespace` (`trim` + collapse whitespace runs to one space).
2. Consecutive removed/added runs form one change block. Within a block, deleted lines and inserted lines are aligned:
   - Similarity = Dice coefficient over character bigrams (short lines ≤ 4 code points fall back to unigram Dice).
   - Small/medium blocks (`n * m ≤ 40,000`) use a monotonic DP maximizing the sum of paired similarities with a threshold of 0.4; 1×1 blocks always pair.
   - Large blocks use bounded-lookahead greedy alignment; a rewrite detector falls back to positional pairing when the two sides share almost nothing.
   - Remaining unpaired lines inside a gap are paired by position; only surplus lines become `deleted` or `inserted`.
3. Paired rows are `modified`; each side receives inline segments from a token-level diff:
   - Latin words (split on camelCase / acronym boundaries), numbers, whitespace runs, and individual CJK characters / punctuation / emoji are tokens.
   - `ignoreCase` and `ignoreWhitespace` apply to inline comparison too, so ignored differences are not highlighted.
4. Trailing newline differences become a dedicated `eof` block/row even if the line contents are identical.

Invariants (enforced by tests):

- Every source line appears exactly once, in order.
- `modified`/`equal` rows have cells on both sides; `deleted` rows only left; `inserted` rows only right; `eof` rows have neither and carry `{left, right}` flags.
- `segments.map(s => s.text).join('') === cell.text` for every cell.
- `block.rowStart..rowEnd` covers the block's rows; every non-equal row points to its block; block ranges are ordered and non-overlapping.
- `similarity = (equal * 2 + modified) / (leftLines + rightLines)`; empty/empty is `1.0`. Similarity is a content-line metric; a trailing-newline-only difference reports `1.0` while still listing one block.

### Merging

`applyBlockCopy(leftText, rightText, block, direction)` makes the target side match the source side for one block:

- `left-to-right`: replace/insert/delete right lines with the left block's lines.
- `right-to-left`: symmetric.
- EOF blocks only adjust the target's trailing-newline state.
- The target's original trailing newline is preserved for content blocks; deleting all target lines yields `''`.
- Copying repeatedly with freshly computed blocks converges (randomized fuzz tests).

The UI snapshots both texts before each merge/edit so undo/redo can restore content and preserve an anchor for selecting the nearest block afterwards.

### Unified Diff

`buildUnifiedDiff` computes its own line diff (including per-line newline flags) rather than deriving output from UI rows. It emits GNU/git-style `---` / `+++` headers, `@@ -a,b +c,d @@` hunks with configurable context (default 3, merging hunks within `2 × context`), and `\ No newline at end of file` markers. It returns `''` when there is nothing to report. Its output is validated with a patch applier and against GNU `diff -U3` over randomized inputs.

### HTML report

`buildHtmlReport` produces a single self-contained HTML document: inline CSS only, no scripts, no external URLs, no inline event handlers. Every user-controlled string is escaped. It includes summary cards, options in effect, file metadata, a side-by-side table with the same inline highlights and EOF rows, a legend and print styles (A4 landscape). It is designed to be opened offline, shared as a file, or printed to PDF.

### Performance

- Common case (3000 lines with 33 scattered blocks): single-digit milliseconds.
- Worst case (3000 lines all changed in one block): ~0.6–0.8 s (dominated by line-level Myers + 3000 inline diffs). Large-block alignment uses the greedy fallback.
- The UI caps accepted file size at 10 MB and does not virtualize rows; it targets everyday documents and source files, not 100k-line logs.

## 4. Desktop architecture

```
renderer (React) ── src/platform.ts ── window.diffAPI ── preload (contextBridge) ── IPC ── main process
      │                                                                                     │
      └── src/lib (diff/merge/report, pure)                                 fs / iconv / jschardet / dialogs
```

- **Main process** (`electron/main.ts`): window lifecycle, single instance, macOS `open-file` and CLI file arguments, native Chinese menu and accelerators, open/save/export/reveal dialogs, file reading with encoding detection, writing with preserved encoding/BOM/EOL, security policy (navigation lock-down, external links, CSP in production).
- **Preload** (`electron/preload.ts`): exposes a narrow `window.diffAPI`; no Node access in the renderer. IPC input is validated in main; sender identity is checked.
- **Renderer** (`src/ui/`): React state machine for documents, options, view state, editing state, history, search, modals, recents and window state. It never calls Electron or Node directly; `src/platform.ts` provides a browser fallback (file input, drag decode, download) for `npm run dev:web`.
- **Diff view** (`src/ui/components/DiffTable.tsx`): two fixed scroll panes (`diff-pane--left/right`) rendered from the same `displayItems`. Vertical scrolling is synchronized via `scrollTop` in both directions. Horizontal scrolling is left independent per pane. Wrapped row heights are measured (clear min-heights → measure both sides → apply `max` as shared `min-height`; re-run on wrap/zoom/rows/`ResizeObserver`/`document.fonts.ready`). The active-block pill is absolutely positioned on the seam, tracking the active block's first row and clamping to the viewport. Scroll requests (`top` / `block` / `match` / `ratio`) compute the target from row offsets and apply the same `scrollTop` to both panes.
- **Inline editing** (`EditingState` + `src/ui/components/InlineEditor.tsx`): `source: 'edit' | 'paste'`, both drafts and `focusSide`. Applying normalizes drafts to LF, preserves each document's original EOL/encoding for edit sessions (adopts detected EOL for pasted docs), records one undo snapshot for edit sessions, clears expanded gaps, updates sizes, and queues selection intent before committing docs. Paste creates two untitled docs and opens the same editor; cancelling a paste returns to the empty welcome screen. While editing, file-card actions, toolbar and destructive shortcuts are blocked; `Esc` and `⌘Enter` are handled at app level so they work regardless of focus.
- **Selection intent safety**: intent is stored in a ref and consumed by an effect that also waits until both docs and a diff exist. This prevents a fast double-open from letting the intermediate one-sided render consume the intent and leave no active difference (`choose-files` race).
- **Window chrome**: `frame: false` with `roundedCorners`/`hasShadow`; renderer draws close/minimize/fullscreen buttons, brand, title and actions in one 46px row. Main exposes allowlisted IPC (`window:minimize`, `window:toggle-maximize`, `window:toggle-fullscreen`, `window:close`, `window:get-state`) and broadcasts `window:state` on fullscreen/maximize/focus changes. On macOS the green button toggles fullscreen; elsewhere maximize. Double-clicking the drag region toggles maximize. In fullscreen, the title bar is fixed out of flow and translated `-101%`; main content starts at y=0. Pointer movement into the top 6px sets `is-revealed` (opaque surface, shadow); leaving hides it. `Esc` exits fullscreen when no modal/search/edit session owns it.
- **Profiles & first launch**: in development (`!app.isPackaged`) the app uses `DiffCompare Dev` unless `--user-data-dir` is explicitly passed (keeps E2E/probe profiles isolated). The packaged app uses the normal `DiffCompare` profile, and no sample/history is seeded; recents only come from successfully opened file pairs.
- **Encoding** (`electron/encoding.ts`): pure Node helpers shared with unit tests. Detection order: BOM → strict UTF-8 → `jschardet` + `iconv-lite`; binary signatures/NUL heuristic; EOL detection and normalization; encoding back to the original encoding on save. Single file size cap lives in `src/shared/contracts.ts` (`MAX_FILE_SIZE`).
- **Native menus & shortcuts**: menu items dispatch `MenuCommand` strings to the renderer. Undo/redo and copy-to-left/right are displayed in the menu without registering a system accelerator on macOS, so the renderer can preserve native text editing undo inside inputs while still supporting application-level undo. Real key presses are coordinated in main (`before-input-event` / focus state) so shortcuts fire once. `Alt+↑/↓` navigation is handled in the renderer for the same reason. While inline editing, save/edit/compare menu commands are guarded and the shortcut sheet explains the inline-editor keys. Full mapping is in the shortcut sheet inside the app (`?`) and the README.
- **Window sizing**: initial size fits the primary display's work area (design target 1440×900, minimum 1080×700); frameless windows remain resizable with `roundedCorners` and shadow. The custom drag region covers the title bar empty space; interactive children are `no-drag`.

## 5. Visual system

- Design tokens live in `src/styles/tokens.css`; dark is the default and `[data-theme='light']` overrides the same semantic variables. Components use tokens rather than raw colors.
- Type: Inter Variable for UI (system CJK fallback), JetBrains Mono Variable for code, both bundled locally (OFL).
- Diff semantics: row-level tints (soft red for left/removed, soft green for right/added, hatched filler rows) live on `.diff-row` as CSS custom properties (`--row-tint`, `--row-hatch`), with stronger inline tokens inside modified lines. Sticky gutters reuse the same tint over an opaque content background so scrolled text never shows through. Search highlights layer on top of inline segments by intersecting text ranges. The active block has subtle gutter/cell edge accents plus the floating copy pill on the seam.
- Window chrome: custom traffic-light buttons use macOS-like colors (softened rather than grayed in inactive windows), brand and actions share the 46px row. Fullscreen reveal uses an opaque surface so content cannot bleed through the bar.
- Both themes, focus-visible outlines, reduced-motion support, semantic buttons/ARIA labels, and keyboard navigation are part of the acceptance criteria. E2E screenshots are checked in both themes at 1440×900 and 1180×760, and fullscreen/nowrap states are captured at 1280×803 / 1180×760.

## 6. Testing strategy

- **Unit (Vitest, `tests/unit/`)**: diff engine cases, inline tokenization, invariants with randomized inputs, merge convergence, unified diff round-trips, HTML escaping/structure, encoding detection and round-trip, performance smoke tests. Demo fixtures are read from `examples/` via `tests/fixtures/demoPair.ts`.
- **E2E (Playwright + Electron, `tests/e2e/run.mjs`)**: launches the real app and exercises: blank welcome + fresh-profile history + custom controls in one row; themes; 1440×900 and 1180×760 layouts; fixed dual panes with long-line independent horizontal scroll, sticky gutters, synchronized vertical scroll and matched wrapped heights; navigation; merging; undo/redo; ignore options; diff-only + gap expansion; search; inline editing (`Esc` cancel, click and `⌘↵` apply); unsaved guards; pasted comparison; GBK/CRLF save-in-place; batch save-as; EOF newline; HTML/patch export; native dialogs; recents + clear-all; drag-and-drop; single-side/swap; keyboard shortcuts; native menu dispatch; fullscreen auto-hide/top reveal/`Esc` exit; binary rejection. It also generates `docs/screenshots/*.png`. Fixtures/derived demo files live under `/tmp/diffcompare-demo` so screenshots contain no local username or checkout path; each launch uses an isolated temporary `--user-data-dir`.
- **Hooks**: interactive elements carry `data-testid` attributes; left-pane rows carry `data-row-kind`, `data-block-index`, `data-active`, `data-row-index`, `data-align-key`; panes carry `diff-pane-left/right`; `diff-table` carries `data-wrap`; file cards carry `data-dirty`; editing uses `inline-editor`, `inline-editor-left/right`, `inline-edit-apply/cancel`. These are treated as a stable test contract (tests scope row queries to the left pane so both panes can stay visible).

## 7. Extension points

- **New diff option**: add the flag to `DiffOptions` (`src/shared/contracts.ts`), thread it through `resolveDiffOptions`, `normalizeLine` and inline token comparison, add toolbar/menu toggles, tests, and update the design doc.
- **New export format**: implement a pure generator in `src/lib/`, expose it through `src/lib/index.ts`, add an export menu item + platform call, unit tests for escaping/format, and an E2E export check.
- **New encoding**: extend the registry and detection mapping in `electron/encoding.ts`; add round-trip tests.
- **Platform packaging**: `scripts/package.mjs` targets macOS arm64 by default; `PACKAGE_ARCH` selects x64. Other platforms need an installer path, platform-specific window chrome and E2E coverage. See `docs/RELEASING.md`.

## 8. Deliberate trade-offs and limits

- Unpaired lines inside a change block are paired positionally, so replacing lines with unrelated content of the same count appears as modified lines (full-line inline highlight) rather than delete + insert. This matches how people read small edits.
- Large blocks (> 40,000 line pairs) use greedy alignment; extremely large insert/delete runs (> 1024 lines) with all other lines rewritten may degrade to positional pairing. The output remains deterministic and valid.
- EOF semantics are literal: `endsWith('\n')` differences always produce an EOF block. `""` vs `"a\n"` yields an inserted line plus an EOF block.
- With ignore options enabled, Unified Diff context uses left-side text for equal lines, so an exported patch is for reading/approximate application and may not reproduce ignored case/whitespace differences.
- HTML report metadata sizes report normalized UTF-8 text size, not original file bytes for non-UTF-8 files.
- English inline highlighting is word-level (with camelCase splitting), not sub-word character-level; CJK is per character.
- Mixed EOL files are read and compared correctly but saved with the dominant EOL once modified.
- Inline editing is an explicit edit mode rather than continuous live editing: drafts only affect the diff after apply; text areas do not wrap and long lines scroll horizontally. This keeps diff recomputation predictable and avoids re-aligning rows under the cursor while typing.
- Horizontal scrolling is deliberately not synchronized between panes: when wrap is off, each file keeps its own horizontal position so users can inspect long lines independently. Only vertical position is shared.
- Sidebar/navigator defaults closed; users who prefer it can open it and the choice persists in local storage.
- Window chrome and fullscreen reveal are tuned for macOS (frameless, custom traffic lights, green = fullscreen). Other platforms fall back to maximize on the green button and are not covered by E2E. Minimize/restore is implemented via Electron's `minimize()` but cannot be asserted in a Dock-less automated session.
- E2E fullscreen assertions require a macOS GUI session that can focus the window and enter native fullscreen. When the desktop session cannot focus the window (headless CI, locked/background session) or fullscreen is unavailable in CI, the test still verifies the titlebar layout and three custom controls, then skips only the fullscreen enter/hide/reveal/exit sub-assertions with a clear log line. Manual/packaged smoke tests cover the full flow when a focused GUI is available.
