# Contributing to DiffCompare

Thanks for taking the time to contribute! Bug reports, design feedback, documentation fixes and pull requests are all welcome.

This project is a small, focused desktop tool. The best contributions keep it **simple, correct and pleasant to use**.

## Before you start

- For anything larger than a small fix, please open an issue first so we can agree on the scope and avoid duplicated work.
- Check existing issues and pull requests to see whether the topic is already being discussed.
- By participating you agree to follow the [Code of Conduct](CODE_OF_CONDUCT.md).

## Development setup

Requirements:

- macOS (the packaged target and the E2E suite are macOS-focused; see [Platform support](#platform-support))
- Node.js ≥ 22.12 (`.nvmrc` pins Node 22; the current release was developed on Node 26)
- npm (the lockfile is generated with npm 11 and the public npm registry)

```bash
git clone https://github.com/Y2ggg/diff-compare.git
cd diff-compare
npm ci
npm run dev        # Vite dev server + Electron
```

If Electron's binary download is slow, set `ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/` before installing/running. The project scripts strip `ELECTRON_RUN_AS_NODE` automatically for Electron launches.

Other commands:

| Command | Purpose |
| --- | --- |
| `npm run dev` | Vite + Electron with hot reload for the renderer (default port 5299; override with `DIFFCOMPARE_DEV_PORT`) |
| `npm run dev:web` | Run the renderer in a normal browser (native dialogs are replaced by file inputs/downloads) |
| `npm run site:build` | Assemble the GitHub Pages website into `_site/`, staging screenshots from `docs/screenshots/` |
| `npm run site:preview` | Assemble the website and serve it locally at `http://localhost:4173/` |
| `npm run build` | Build the renderer (`dist/`) and Electron bundles (`dist-electron/`) |
| `npm run start` | Build, then launch Electron in production mode |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | Vitest unit tests |
| `npm run test:e2e` | Build, then run Playwright-driven Electron E2E tests and refresh screenshots |
| `npm run package` | Build `.app`, `.zip`, `.dmg` under `release/` (macOS) |

## Project layout

| Path | What lives there |
| --- | --- |
| `src/lib/` | Pure diff engine: line alignment, inline diff, merge, Unified Diff, HTML report. No DOM or Electron imports. |
| `src/shared/` | Shared contracts and model types between renderer, preload and main. |
| `src/ui/` | React UI, state, hooks and styles. |
| `src/platform.ts` | Renderer-facing platform facade (Electron bridge + browser fallback). |
| `electron/` | Main process, preload bridge, native menus, shortcuts, encoding helpers. |
| `scripts/` | Build, dev, start, packaging and website assembly scripts. |
| `site/` | Static GitHub Pages website: home, About page, styles, scripts and local fonts. |
| `tests/unit/` | Vitest unit tests. |
| `tests/e2e/` | Playwright + Electron end-to-end suite (`run.mjs`) and fixtures. |
| `docs/` | Design notes, releasing guide and screenshots. |

See [`docs/DESIGN.md`](docs/DESIGN.md) for the product/engineering design and [`docs/RELEASING.md`](docs/RELEASING.md) for release steps.

The website is plain HTML/CSS/JS under `site/`. Use `npm run site:preview` to check a change, and keep the duplicated header/footer markup in `index.html` and `about.html` in sync. The Pages workflow and release-facing website updates are covered in [`docs/RELEASING.md`](docs/RELEASING.md#website-github-pages).

## Engineering guidelines

- **TypeScript strict mode** is required; `npm run typecheck` must pass.
- **Keep the engine pure.** Diff/merge/report logic belongs in `src/lib/` and must not touch the DOM, Electron or React. Add unit tests for algorithm changes, especially edge cases: EOF newlines, ignore options, CRLF, CJK, and copy convergence.
- **UI talks through `src/platform.ts`.** Do not access `window.diffAPI` or Electron APIs directly from components. If the bridge contract changes, update `src/shared/contracts.ts`, `electron/preload.ts` and `src/platform.ts` together.
- **Design tokens first.** Use the semantic variables in `src/styles/tokens.css`; keep both dark and light themes working. Avoid hard-coded colors unless there is a clear reason.
- **Preserve keyboard and input behavior.** Typing in search fields and editable diff lines must keep native undo/redo, copy/paste, selection and IME composition; application shortcuts should ignore editable targets except for explicitly global ones (`⌘F`, `⌘S`, `Esc`, `⌘O`). Diff lines are always-editable textareas: do not add an edit mode button or modal. Line operations live in `src/ui/utils/liveEdit.ts` and are covered by unit tests; keep caret restoration working when rows realign (see `DiffTable` pending-caret effect). Editing while 「仅显示差异」 is on must exit diff-only so a row cannot vanish under the caret.
- **Keep E2E hooks stable.** Interactive elements and key states carry `data-testid` attributes used by `tests/e2e/run.mjs`. When changing markup, keep existing `data-testid` names or update the E2E suite in the same PR. Remember both panes render rows: scope row queries to `[data-testid="diff-pane-left"]` (left rows carry `data-testid="diff-row"`); ghost rows use `.diff-row--ghost` and are excluded from row counts. Editable lines are `diff-input-left-N` / `diff-input-right-N`; fullscreen exit is `exit-fullscreen`.
- **Screenshots are generated.** `npm run test:e2e` writes `docs/screenshots/*.png`; do not hand-edit them. The E2E fixtures live under `/tmp/diffcompare-demo` and every launch passes a temporary `--user-data-dir`, so screenshots do not leak local usernames, checkout paths or local history.
- **Profiles.** Development runs use an isolated `DiffCompare Dev` userData directory unless `--user-data-dir` is passed; E2E/probe launches should always pass one so the real app profile and dev profile stay clean.
- **No new network calls at runtime.** The app is local-only; it must not send telemetry or upload file contents.
- **Dependencies**: prefer the platform and existing stack over new packages. Runtime dependencies are intentionally tiny (`iconv-lite`, `jschardet`); renderer dependencies are bundled by Vite. Update license notices if you add a bundled dependency.

## Tests

Before opening a pull request, run:

```bash
npm run typecheck
npm test
npm run build
npm run site:build   # for website changes (or use npm run site:preview)
npm run test:e2e   # macOS; launches a real Electron window
```

Useful E2E options:

- `E2E_SKIP_BUILD=1 npm run test:e2e` — reuse the existing build.
- `E2E_GREP="merge" npm run test:e2e` — run only tests whose name contains the substring.
- E2E requires a macOS session capable of opening Electron windows. It is not run on Linux CI. Fullscreen assertions additionally require the session to focus the window and enter native fullscreen; when unavailable (headless/locked session, or CI), the test still checks the normal titlebar layout and logs that only the fullscreen sub-assertions were skipped. The normal-mode titlebar/fullscreen implementation keeps the action bar in fullscreen but omits controls, icon and app name entirely.

If you change UI behavior, include a screenshot or describe the visual change in your PR. If you change diff behavior, add unit tests in `tests/unit/` and mention the edge cases covered.

## Pull requests

1. Fork the repo and create a topic branch (`feat/...`, `fix/...`, `docs/...`).
2. Keep commits focused and write clear commit messages (conventional prefixes like `feat:`, `fix:`, `docs:`, `chore:` are appreciated but not enforced).
3. Update docs (`README.md`, `docs/DESIGN.md`, `CHANGELOG.md`) when behavior or setup changes.
4. Make sure the checklist in the PR template is complete.
5. Be responsive to review comments; small, incremental PRs are easier to review and land.

## Platform support

The packaged app and E2E suite currently target **macOS (Apple Silicon)**. The codebase is written with cross-platform Electron + web APIs and may run on other platforms from source, but Windows/Linux have not been tested and some UI/native chrome details are macOS-specific. Cross-platform contributions are welcome, but please state clearly what was tested.

## Reporting bugs

Use the issue template and include:

- DiffCompare version and macOS version;
- steps to reproduce, expected vs actual behavior;
- a minimal pair of sample texts if the issue is diff-related (remove sensitive content);
- screenshots or console output when relevant.

For security issues, follow [SECURITY.md](SECURITY.md) instead of opening a public issue.

## License

By contributing, you agree that your contributions are licensed under the [MIT License](LICENSE).
