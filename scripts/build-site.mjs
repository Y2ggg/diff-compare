#!/usr/bin/env node
/**
 * Assemble the static website for GitHub Pages.
 *
 * The site source lives in `site/`. Screenshots stay owned by the Electron E2E
 * suite under `docs/screenshots/`, so they are staged into the output instead
 * of being duplicated in the repository. The generated `_site/` directory is
 * ignored by git and served by the Pages workflow.
 */
import { cp, mkdir, rm } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const siteSource = join(repoRoot, 'site');
const screenshotsSource = join(repoRoot, 'docs', 'screenshots');
const outputDir = join(repoRoot, '_site');

await rm(outputDir, { recursive: true, force: true });
await mkdir(outputDir, { recursive: true });
await cp(siteSource, outputDir, { recursive: true });
await cp(screenshotsSource, join(outputDir, 'assets', 'screenshots'), { recursive: true });

console.log(`Built website into ${relative(repoRoot, outputDir)}/`);
