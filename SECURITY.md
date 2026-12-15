# Security Policy

## Supported versions

| Version | Supported |
| --- | --- |
| 1.x | ✅ |

## Reporting a vulnerability

Please **do not** open a public issue for security vulnerabilities. Use GitHub's private vulnerability reporting:

1. Open the repository's **Security** tab.
2. Choose **Report a vulnerability** (Private vulnerability reporting must be enabled by the maintainer in repository settings).
3. Include the affected version, macOS version, reproduction steps, and impact.

If private reporting is unavailable, open a minimal issue asking the maintainer for a private channel without including exploit details. This is a small volunteer project; responses are best effort.

## Scope

DiffCompare is a local desktop application. It does not run a server, does not send telemetry, and does not upload file contents. By design:

- All file access goes through a small set of IPC handlers in the Electron main process; the renderer runs with `contextIsolation`, no Node integration and a sandboxed preload bridge.
- Untrusted content is rendered through React (no `dangerouslySetInnerHTML`), and exported HTML reports escape all user text and contain no scripts or external resources.
- Production builds use a strict Content-Security-Policy, block navigation/new windows, and open external links only through the system browser.
- Files above 10 MB and binary files are rejected before comparison.

Relevant areas for reports include: IPC sender validation, preload bridge exposure, path handling, HTML report injection, Electron security configuration, and unsafe handling of file contents or encodings.

## Out of scope

- Vulnerabilities that require an attacker to already control the user's local files or machine.
- Issues in third-party dependencies that are fixed upstream; please report those upstream and open an issue here for tracking.
- The lack of Apple Developer ID signing / notarization (documented limitation; contributes to Gatekeeper warnings on other Macs, not a memory-safety issue).
- Denial of service caused by intentionally pathological but allowed inputs within the 10 MB limit (e.g. very large single-line inputs) — still welcome as a bug report, but treated as a regular issue.

## Release integrity

Release builds are produced locally by `npm run package` and ad-hoc signed. A `SHA256SUMS` file is written next to the `.dmg` / `.zip` artifacts in `release/`; verify downloads against it when available on the Releases page.
