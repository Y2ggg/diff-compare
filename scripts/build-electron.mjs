#!/usr/bin/env node
/**
 * Bundle the Electron main process and preload script with esbuild.
 *
 * Outputs (clean, repeatable):
 *   dist-electron/main.cjs     main process (CJS, external: electron + runtime deps)
 *   dist-electron/preload.cjs  sandboxed preload bridge (CJS, external: electron only)
 *
 * `iconv-lite` and `jschardet` stay external so the packaged app ships them as
 * regular production dependencies inside app.asar; the preload bundle is
 * verified to require nothing but `electron` (sandbox requirement).
 */

import { build } from 'esbuild';
import { mkdir, readFile, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptPath = fileURLToPath(import.meta.url);
export const projectRoot = path.resolve(path.dirname(scriptPath), '..');
export const outDir = path.join(projectRoot, 'dist-electron');

const MAIN_EXTERNALS = ['electron', 'iconv-lite', 'jschardet'];
const PRELOAD_EXTERNALS = ['electron'];

function formatBytes(bytes) {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

function collectRequires(source) {
  const result = new Set();
  const regex = /require\(\s*["']([^"']+)["']\s*\)/g;
  let match;
  while ((match = regex.exec(source)) !== null) result.add(match[1]);
  return [...result];
}

export async function buildElectron({ silent = false } = {}) {
  const log = (...args) => {
    if (!silent) console.log(...args);
  };
  log('▶ 构建 Electron 产物 (esbuild)…');

  await rm(outDir, { recursive: true, force: true });
  await mkdir(outDir, { recursive: true });

  const shared = {
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node22',
    absWorkingDir: projectRoot,
    logLevel: 'warning',
    legalComments: 'none',
    sourcemap: false,
    minify: false,
    treeShaking: true,
    charset: 'utf8',
    metafile: false,
  };

  await build({
    ...shared,
    entryPoints: [path.join(projectRoot, 'electron', 'main.ts')],
    outfile: path.join(outDir, 'main.cjs'),
    external: MAIN_EXTERNALS,
  });

  await build({
    ...shared,
    entryPoints: [path.join(projectRoot, 'electron', 'preload.ts')],
    outfile: path.join(outDir, 'preload.cjs'),
    external: PRELOAD_EXTERNALS,
  });

  // Sanity checks: outputs exist, preload stays sandbox-safe, main keeps its
  // runtime dependencies external so the packaged app can resolve them.
  const mainPath = path.join(outDir, 'main.cjs');
  const preloadPath = path.join(outDir, 'preload.cjs');
  const [mainSource, preloadSource, mainStat, preloadStat] = await Promise.all([
    readFile(mainPath, 'utf8'),
    readFile(preloadPath, 'utf8'),
    stat(mainPath),
    stat(preloadPath),
  ]);

  const preloadRequires = collectRequires(preloadSource);
  const badPreload = preloadRequires.filter((name) => name !== 'electron');
  if (badPreload.length > 0) {
    throw new Error(
      `preload 产物只能依赖 electron（sandbox 限制），但检测到：${badPreload.join(', ')}`,
    );
  }
  const mainRequires = collectRequires(mainSource);
  const missingRuntimeDeps = ['iconv-lite', 'jschardet'].filter((name) => !mainRequires.includes(name));
  if (missingRuntimeDeps.length > 0) {
    console.warn(
      `⚠️ main.cjs 未直接 require ${missingRuntimeDeps.join(', ')}；若打包后无法解码文件，请检查依赖是否被内联。`,
    );
  }

  log(`  ✓ dist-electron/main.cjs      ${formatBytes(mainStat.size)}  (requires: ${mainRequires.join(', ')})`);
  log(`  ✓ dist-electron/preload.cjs   ${formatBytes(preloadStat.size)}  (requires: ${preloadRequires.join(', ') || '无'})`);
  return { mainPath, preloadPath };
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === scriptPath;
if (isDirectRun) {
  buildElectron().catch((error) => {
    console.error('✗ Electron 构建失败:', error);
    process.exitCode = 1;
  });
}
