## Summary

<!-- What does this PR change and why? Link related issues with "Closes #123". -->

## Type of change

- [ ] Bug fix
- [ ] New feature
- [ ] Refactor / internal improvement
- [ ] Documentation
- [ ] Build / packaging / tooling

## Testing

- [ ] `npm run typecheck`
- [ ] `npm test`
- [ ] `npm run build`
- [ ] `npm run site:build` (for website changes)
- [ ] `npm run test:e2e` (macOS; required for UI / Electron changes)
- [ ] Manual check of the packaged app (`npm run package`), if packaging or Electron runtime changed

## Screenshots / recordings

<!-- For UI or website changes, include before/after screenshots in both themes if relevant. E2E refreshes docs/screenshots. -->

## Checklist

- [ ] Diff logic changes are covered by unit tests, including edge cases (EOF newline, ignore options, CRLF, CJK, copy convergence).
- [ ] UI changes keep keyboard access, focus handling and both themes working.
- [ ] New `data-testid` hooks are added or existing ones preserved for E2E.
- [ ] Docs updated (`README.md`, `docs/DESIGN.md`, `CHANGELOG.md`, website copy for release-facing changes) when behavior or setup changes.
- [ ] Bundled dependencies / fonts / assets updated in `THIRD_PARTY_NOTICES.md` and `licenses/` if applicable.
- [ ] No local paths, credentials, screenshots with private content, or build artifacts (`dist/`, `release/`, `_site/`) are staged.
