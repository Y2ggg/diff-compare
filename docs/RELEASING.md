# Releasing DiffCompare

This guide covers version bumps, verification, packaging, and publishing a release. It assumes a GitHub remote and the `gh` CLI for publishing; any Git host with release assets works.

## One-time repository setup

Recommended settings when making the repository public:

- **Description**: `A focused text comparison desktop app for macOS — directly editable fixed dual panes, live re-diff, word-level highlighting, block merge, encoding-aware save and diffs export.`
- **Topics**: `diff`, `text-compare`, `electron`, `macos`, `developer-tools`, `typescript`, `react`.
- **License**: detected as MIT from `LICENSE`.
- **Features**: Issues on; enable **Private vulnerability reporting** under *Settings → Security* so [SECURITY.md](../SECURITY.md) works; Discussions optional.
- **Social preview**: upload `docs/screenshots/workspace-dark.png` (or a 1280×640 crop).
- **Releases**: use GitHub Releases for binaries. `release/` is git-ignored and should not be committed.
- **Website**: GitHub Pages at `https://y2ggg.github.io/diff-compare/` (see [Website (GitHub Pages)](#website-github-pages)); the repository **About → Website** points there.
- CI badge and release links in `README.md` / `README.en.md` point at `https://github.com/Y2ggg/diff-compare` (see [Repository metadata](#repository-metadata)).
- If this is a fork or a renamed project, change `name`, `APP_NAME`, `APP_BUNDLE_ID` and the app icon before publishing (see [Renaming](#renaming)).

### Repository metadata

The current repository is **https://github.com/Y2ggg/diff-compare**; `package.json` already contains:

```json
{
  "repository": { "type": "git", "url": "https://github.com/Y2ggg/diff-compare.git" },
  "homepage": "https://y2ggg.github.io/diff-compare/",
  "bugs": { "url": "https://github.com/Y2ggg/diff-compare/issues" }
}
```

If you rename or move the project, update `package.json`, the CI/release links in `README.md` / `README.en.md`, the clone URL in `CONTRIBUTING.md`, the GitHub **About** panel (description, website, topics, releases link, README), and the website URLs described under [Renaming](#renaming).

## Website (GitHub Pages)

The project website is the framework-free static site under [`site/`](../site). It is deployed from `main` by [`.github/workflows/pages.yml`](../.github/workflows/pages.yml) whenever `site/**`, `docs/screenshots/**`, `scripts/build-site.mjs`, or the workflow itself changes. It can also be triggered with **Actions → GitHub Pages → Run workflow**.

### One-time setup

- In **Settings → Pages**, set **Source** to **GitHub Actions** (not a branch). With the `gh` CLI:

  ```bash
  gh api -X POST repos/Y2ggg/diff-compare/pages -f build_type=workflow
  ```

  If a Pages site already exists, use `PATCH` with the same `build_type=workflow`. If the workflow fails with `Get Pages site failed`, Pages is not enabled yet; enable it and rerun the workflow.
- In **About**, set **Website** to `https://y2ggg.github.io/diff-compare/`. The home page is served at `/diff-compare/` and the About page at `/diff-compare/about.html`.
- Keep `scripts/build-site.mjs` as the only staging step. It copies `site/` into the git-ignored `_site/` directory, then copies `docs/screenshots/` into `_site/assets/screenshots/`, where the pages expect `./assets/screenshots/<name>.png`.

### Local preview

```bash
npm run site:preview   # assemble _site/ and serve http://localhost:4173/
npm run site:build     # assemble _site/ only (CI runs this too)
```

`_site/` is generated output and is never committed. If port 4173 is busy, Vite preview moves to the next free port and prints the URL.

### Structure and maintenance

- `site/index.html` — landing page: hero, proof strip, feature bento, shortcut band, screenshot showcase, About teaser and download card.
- `site/about.html` — project story, design principles, architecture, release timeline, FAQ and closing call to action.
- `site/styles.css` — tokens, typography, buttons, header and footer shared by both pages; `site/home.css` and `site/about.css` hold page-specific styles.
- `site/main.js` — theme toggle, keyboard-accessible showcase tabs and tab screenshot pre-warming; `site/theme.js` restores the saved theme before first paint.
- `site/assets/` — brand mark, Apple touch icon, Inter and JetBrains Mono subsets, and the matching OFL license texts. Fonts are copied from the already-pinned `@fontsource-variable` packages; update them and their licenses together if the bundled fonts change.
- All pages are plain static HTML/CSS/JS. The header and footer markup is duplicated in both HTML files, so navigation, footer links and metadata changes must be applied to both.

When a release changes any of the following, update the site before pushing:

- the version and direct asset URLs in `site/index.html` (hero badge, download card copy, `.dmg` / `.zip` / `SHA256SUMS` links);
- the release date and version timeline in `site/about.html`;
- test counts (currently 200 unit + 15 E2E) and feature claims if the suite or feature set changed;
- canonical, `og:url` and `og:image` URLs if the repository moves or a custom domain is added.

The website copy is in Chinese. CI's verify job runs `npm run site:build` so a missing asset or broken staging script fails before deployment.

## Versioning

The project follows [Semantic Versioning](https://semver.org/). For a release `X.Y.Z`, update:

1. `package.json` → `"version": "X.Y.Z"`.
2. `src/shared/contracts.ts` → `APP_VERSION = 'X.Y.Z'` (used by the title/About panel and report metadata).
3. `CHANGELOG.md` → add a `## X.Y.Z — YYYY-MM-DD` section.
4. Run `npm install --package-lock-only --ignore-scripts --no-audit --no-fund` so the root version in `package-lock.json` matches.
5. If the Electron version changes, verify the `electron` dependency and mention it in the changelog.
6. Update the website's release references (`site/index.html` version, release date and direct asset links; `site/about.html` timeline) as described under [Website (GitHub Pages)](#website-github-pages).

## Pre-release checklist

Run from a clean checkout with the public npm registry:

```bash
git status --short          # should be clean
npm ci
npm run typecheck
npm test                    # 200 unit tests
npm run test:e2e            # 15 E2E tests; refreshes docs/screenshots
npm run site:build           # verify the GitHub Pages output can be assembled
npm run package             # .app, .zip, .dmg, SHA256SUMS under release/
```

Packaging notes:

- `npm run package` uses the official Electron download by default. Set `ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/` if GitHub is slow from your network.
- The script re-signs the `.app` ad-hoc after bundling; `codesign --verify --deep --strict release/DiffCompare-darwin-arm64/DiffCompare.app` must pass.
- `release/SHA256SUMS` contains checksums for the `.zip` and `.dmg`. Verify with `cd release && shasum -a 256 -c SHA256SUMS`.
- Verify the archives themselves: mount the DMG and check the app; extract the ZIP with `ditto -x -k release/DiffCompare-X.Y.Z-macOS-arm64.zip "$(mktemp -d)"` (macOS Archive Utility behavior) and run `codesign --verify --deep --strict` on the result. Plain `unzip` may drop extended attributes/symlink metadata and report a broken seal even though Finder extraction is valid.
- Launch and smoke-test the packaged app. Use a temporary profile for the file-comparison checks so the build machine's real profile stays untouched:

  ```bash
  # If your shell has ELECTRON_RUN_AS_NODE set, clear it for this command.
  env -u ELECTRON_RUN_AS_NODE open -n \
    "release/DiffCompare-darwin-arm64/DiffCompare.app" \
    --args --user-data-dir="$(mktemp -d /tmp/diffcompare-smoke.XXXXXX)" \
      --open-left=examples/release-notes-v2.4.md --open-right=examples/release-notes-v2.5.md
  ```

  Confirm: both panes are always visible with 48 aligned rows and 10 differences; wrap off gives independent horizontal scrolling with sticky line numbers while vertical scroll stays synced; click any line and type/paste directly — rows, highlights and counts update live with no edit button or apply step, `Enter` splits a line and Backspace/Delete joins lines, and titlebar undo restores the edit after leaving the field; merge + undo; theme toggle; export; normal mode places close/minimize/fullscreen controls, brand and actions on one row; in fullscreen the control group and icon/app name are gone (no reserved left slot), the action buttons and comparison title stay in the 38px bar, the explicit 「退出全屏」 button and `Esc` both exit; quit cleanly.

  Also verify a genuinely fresh profile has no history or sample content:

  ```bash
  env -u ELECTRON_RUN_AS_NODE open -n \
    "release/DiffCompare-darwin-arm64/DiffCompare.app" \
    --args --user-data-dir="$(mktemp -d /tmp/diffcompare-first-run.XXXXXX)"
  ```

  Confirm: minimal welcome screen with 「选择两份文件」/「粘贴文本」, no recent entries, no 「示例」 anywhere in the UI or menus. Development runs (`npm run dev`) use the isolated `DiffCompare Dev` profile and must not affect the packaged `DiffCompare` profile.
- If you launched the packaged app without `--user-data-dir` on the build machine, remove `~/Library/Application Support/DiffCompare` afterwards so local test history is not mistaken for shipped data (user data is never bundled in the `.app`, but this keeps local re-tests clean).
- Check that `docs/screenshots/` contains no contributor username or local checkout path. E2E writes fixtures under `/tmp/diffcompare-demo` and launches with a temporary `--user-data-dir`.
- Review the git diff and ensure `release/`, `dist/`, `dist-electron/`, and `node_modules/` are not staged.

## Package and publish

```bash
# 1. Build artifacts (from a clean, committed tree)
npm run package

# 2. Choose a version and update files as described above, commit
git add -A
git commit -m "release: vX.Y.Z"
git tag -a vX.Y.Z -m "DiffCompare X.Y.Z"

# 3. Push branch and tag
git push origin main
git push origin vX.Y.Z

# 4. Create the GitHub release and attach artifacts
gh release create vX.Y.Z \
  release/DiffCompare-X.Y.Z-macOS-arm64.dmg \
  release/DiffCompare-X.Y.Z-macOS-arm64.zip \
  release/SHA256SUMS \
  --title "DiffCompare X.Y.Z" \
  --notes-file <(sed -n '/^## X.Y.Z/,/^## /p' CHANGELOG.md | sed '$d')
```

If you prefer the web UI: **Releases → Draft a new release**, select the tag, upload the DMG, ZIP and `SHA256SUMS`, and paste the changelog section as release notes.

The release assets are:

| File | Purpose |
| --- | --- |
| `DiffCompare-X.Y.Z-macOS-arm64.dmg` | Mount, drag DiffCompare into Applications |
| `DiffCompare-X.Y.Z-macOS-arm64.zip` | Portable app bundle |
| `SHA256SUMS` | SHA-256 checksums for both artifacts (`shasum -a 256 -c SHA256SUMS`) |

The current release line is **1.2.0** (artifacts `DiffCompare-1.2.0-macOS-arm64.dmg/.zip`).

## Signing and Gatekeeper

Current builds are **ad-hoc signed** (valid bundle seal) but **not notarized**. On the build machine (and other Macs after right-click → Open or removing the quarantine flag) they launch normally. For wider distribution:

- Obtain an Apple Developer ID Application certificate.
- Sign `DiffCompare.app` (nested helpers and frameworks first, then the app) with hardened runtime and a timestamp, e.g. `codesign --force --deep --options runtime --sign "Developer ID Application: …"`.
- Notarize with `xcrun notarytool submit …` and staple with `xcrun stapler staple`.
- Update `scripts/package.mjs` and this guide; keep `SHA256SUMS` in the release.

Ad-hoc signing should remain the fallback for contributors without a certificate.

## Renaming

If you publish under a different name (for example to avoid colliding with an existing project), update at least:

- `package.json` (`name`, `description`, `keywords`, repository URLs)
- `src/shared/contracts.ts` (`APP_NAME`, `APP_VERSION`)
- `scripts/package.mjs` (`APP_NAME`, `APP_BUNDLE_ID`, artifact names) and `electron/main.ts` (`APP_TITLE`, `APP_NAME` used for the `DiffCompare Dev` profile, user data directory follows `app.setName`)
- `build/icon.svg`, `build/icon.icns`, `build/icon-1024.png`, `src/assets/brand-mark.svg`, and the welcome-screen brand text
- `site/` (brand references, canonical / Open Graph URLs, GitHub links and release asset URLs), plus the matching copies under `site/assets/`
- `README.md`, `README.en.md`, `CHANGELOG.md`, `docs/*`, `THIRD_PARTY_NOTICES.md` trademarks section
- `examples/` demo content and test expectations that include the brand name (search for `星河笔记` / `DiffCompare`), plus the direct-edit / fullscreen screenshots in `docs/screenshots/`
- E2E assertions and screenshots (`npm run test:e2e` regenerates screenshots)

Keep the bundle identifier unique and reverse-DNS based (`com.<owner>.<app>`), especially before signing or notarizing.

## Post-release

- Verify the release assets download and checksums match.
- Confirm the GitHub Pages workflow deployed and the new version links on the website resolve.
- Optionally upload a fresh screenshot to the GitHub social preview.
- Announce changes and update the README release link/badges.
- Open a milestone or tracking issue for the next version.
