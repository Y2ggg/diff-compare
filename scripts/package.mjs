#!/usr/bin/env node
/**
 * Package DiffCompare as a macOS .app, a .zip and (best effort) a .dmg.
 *
 * Outputs:
 *   release/DiffCompare-darwin-arm64/DiffCompare.app
 *   release/DiffCompare-<version>-macOS-arm64.zip
 *   release/DiffCompare-<version>-macOS-arm64.dmg     (non-blocking)
 *
 * Notes:
 *  - The app bundle ships only `dist/`, `dist-electron/`, `package.json` and
 *    production `node_modules` (pruned by @electron/packager). `iconv-lite` and
 *    `jschardet` stay external in main.cjs, so they must survive pruning — this
 *    script verifies the asar contents afterwards.
 *  - Electron is downloaded from the official Electron releases by default;
 *    set ELECTRON_MIRROR (e.g. https://npmmirror.com/mirrors/electron/) when
 *    GitHub is slow from your network.
 *  - The bundle is re-signed ad-hoc after @electron/packager finishes, so
 *    Finder/open launches work on the build machine. No Developer ID
 *    certificate is configured: distributing to other Macs still requires
 *    Developer ID signing + notarization (or the usual quarantine workaround).
 */

import { packager } from '@electron/packager';
import { listPackage } from '@electron/asar';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, promises as fsp } from 'node:fs';
import path from 'node:path';
import { buildElectron, projectRoot } from './build-electron.mjs';

const APP_NAME = 'DiffCompare';
const APP_BUNDLE_ID = 'com.diffcompare.app';
const APP_CATEGORY = 'public.app-category.developer-tools';
const TARGET_PLATFORM = 'darwin';
const TARGET_ARCH = process.env.PACKAGE_ARCH || 'arm64';

const releaseDir = path.join(projectRoot, 'release');
const distIndex = path.join(projectRoot, 'dist', 'index.html');
const distElectronDir = path.join(projectRoot, 'dist-electron');
const iconPath = path.join(projectRoot, 'build', 'icon.icns');
const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';

/**
 * Only dist/, dist-electron/, package.json and production node_modules belong
 * in app.asar. Paths are matched against "/relative/path" as packager does;
 * anchored patterns keep files inside production dependencies intact.
 */
const IGNORE_PATTERNS = [
  /^\/src($|\/)/,
  /^\/tests($|\/)/,
  /^\/docs($|\/)/,
  /^\/examples($|\/)/,
  /^\/electron($|\/)/,
  /^\/scripts($|\/)/,
  /^\/build($|\/)/,
  /^\/release($|\/)/,
  /^\/dist-electron\/.*\.map$/,
  /^\/dist\/.*\.map$/,
  /^\/node_modules\/\.vite($|\/)/,
  /^\/node_modules\/\.vite-temp($|\/)/,
  /^\/node_modules\/\.vitest-cache($|\/)/,
  /^\/node_modules\/\.cache($|\/)/,
  /^\/node_modules\/\.package-lock\.json$/,
  /^\/index\.html$/,
  /^\/vite\.config\.[cm]?[jt]s$/,
  /^\/vitest\.config\.[cm]?[jt]s$/,
  /^\/tsconfig[^/]*\.json$/,
  /^\/package-lock\.json$/,
  /^\/README(\.[^/]+)?\.md$/i,
  /^\/CHANGELOG\.md$/i,
  /^\/CONTRIBUTING\.md$/i,
  /^\/CODE_OF_CONDUCT\.md$/i,
  /^\/SECURITY\.md$/i,
  /^\/THIRD_PARTY_NOTICES\.md$/i,
  /^\/LICENSE$/i,
  /^\/licenses($|\/)/,
  /^\/\.github($|\/)/,
  /^\/\.git($|\/)/,
  /^\/\.gitignore$/,
  /^\/\.gitattributes$/,
  /^\/\.editorconfig$/,
  /^\/\.nvmrc$/,
  /^\/\.DS_Store$/,
  /^\/\.vscode($|\/)/,
  /^\/\.idea($|\/)/,
  /^\/\.env(\.|$)/,
  /^\/\.vite($|\/)/,
  /^\/test-results($|\/)/,
  /^\/playwright-report($|\/)/,
  /^\/.*\.log$/,
  /^\/.*\.tmp$/,
];

function log(...args) {
  console.log('[package]', ...args);
}

function warn(...args) {
  console.warn('[package] ⚠️', ...args);
}

function run(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: 'inherit', ...options });
    child.on('error', reject);
    child.on('exit', (code, signal) => {
      if (code === 0) resolve();
      else
        reject(
          new Error(
            `${command} ${args.join(' ')} 退出（code=${code ?? 'null'}${signal ? `, signal=${signal}` : ''}）`,
          ),
        );
    });
  });
}

function runCapture(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'], ...options });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => {
      stdout += String(chunk);
    });
    child.stderr.on('data', (chunk) => {
      stderr += String(chunk);
    });
    child.on('error', reject);
    child.on('exit', (code, signal) => {
      if (code === 0) resolve({ stdout, stderr });
      else
        reject(
          new Error(
            `${command} ${args.join(' ')} 退出（code=${code ?? 'null'}${signal ? `, signal=${signal}` : ''}）: ${(stderr || stdout).trim().slice(0, 300)}`,
          ),
        );
    });
  });
}

function formatBytes(bytes) {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

async function readJson(filePath) {
  return JSON.parse(await fsp.readFile(filePath, 'utf8'));
}

async function newestMtime(dirPath) {
  let newest = 0;
  let entries;
  try {
    entries = await fsp.readdir(dirPath, { withFileTypes: true });
  } catch {
    return newest;
  }
  for (const entry of entries) {
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      newest = Math.max(newest, await newestMtime(full));
    } else if (entry.isFile()) {
      try {
        const info = await fsp.stat(full);
        newest = Math.max(newest, info.mtimeMs);
      } catch {
        /* ignore */
      }
    }
  }
  return newest;
}

/** Build the renderer if dist/index.html is missing or older than its sources. */
async function ensureWebBuild() {
  let needsBuild = !existsSync(distIndex);
  let reason = needsBuild ? 'dist/index.html 不存在' : '';
  if (!needsBuild) {
    try {
      const distMtime = (await fsp.stat(distIndex)).mtimeMs;
      const sourceTimes = await Promise.all([
        newestMtime(path.join(projectRoot, 'src')),
        newestMtime(path.join(projectRoot, 'examples')),
        fsp
          .stat(path.join(projectRoot, 'index.html'))
          .then((s) => s.mtimeMs)
          .catch(() => 0),
        fsp
          .stat(path.join(projectRoot, 'vite.config.ts'))
          .then((s) => s.mtimeMs)
          .catch(() => 0),
      ]);
      const newestSource = Math.max(...sourceTimes);
      if (newestSource > distMtime) {
        needsBuild = true;
        reason = 'dist/index.html 早于最新源码';
      }
    } catch {
      /* ignore */
    }
  }
  if (needsBuild) {
    log(`构建 Web 界面（${reason}）…`);
    await run(npmCmd, ['run', 'build:web'], { cwd: projectRoot });
  } else {
    log('dist/index.html 已是最新，跳过 Web 构建');
  }
}

async function readPlist(plistPath) {
  try {
    const { stdout } = await runCapture('plutil', ['-convert', 'json', '-o', '-', plistPath]);
    return JSON.parse(stdout);
  } catch {
    return null;
  }
}

function checkAsarContents(asarPath) {
  let entries;
  try {
    entries = listPackage(asarPath, { isPack: false });
  } catch (error) {
    try {
      entries = listPackage(asarPath);
    } catch {
      throw new Error(`无法读取 app.asar：${error instanceof Error ? error.message : String(error)}`);
    }
  }
  const normalized = entries.map((entry) => (entry.startsWith('/') ? entry : `/${entry}`));
  const has = (prefix) => normalized.some((entry) => entry === prefix || entry.startsWith(`${prefix}/`));
  const checks = {
    'dist/index.html': normalized.includes('/dist/index.html'),
    'dist-electron/main.cjs': normalized.includes('/dist-electron/main.cjs'),
    'dist-electron/preload.cjs': normalized.includes('/dist-electron/preload.cjs'),
    'package.json': normalized.includes('/package.json'),
    'node_modules/iconv-lite': has('/node_modules/iconv-lite'),
    'node_modules/jschardet': has('/node_modules/jschardet'),
    'node_modules/safer-buffer': has('/node_modules/safer-buffer'),
  };
  const forbidden = {
    'src/': has('/src'),
    'tests/': has('/tests'),
    'docs/': has('/docs'),
    'electron/': has('/electron'),
    'scripts/': has('/scripts'),
    'examples/': has('/examples'),
    'build/': has('/build'),
    'release/': has('/release'),
    'index.html(根)': normalized.includes('/index.html'),
    'README*': normalized.some((entry) => /^\/README/i.test(entry)),
    'CHANGELOG.md': normalized.includes('/CHANGELOG.md'),
    'CONTRIBUTING.md': normalized.includes('/CONTRIBUTING.md'),
    'SECURITY.md': normalized.includes('/SECURITY.md'),
    'CODE_OF_CONDUCT.md': normalized.includes('/CODE_OF_CONDUCT.md'),
    'THIRD_PARTY_NOTICES.md': normalized.includes('/THIRD_PARTY_NOTICES.md'),
    'licenses/': has('/licenses'),
    '.github/': has('/.github'),
    '.nvmrc': normalized.includes('/.nvmrc'),
    '.editorconfig': normalized.includes('/.editorconfig'),
    '.gitattributes': normalized.includes('/.gitattributes'),
  };
  // Production modules that actually have files inside the archive.
  const moduleNames = new Set();
  for (const entry of normalized) {
    if (!entry.startsWith('/node_modules/')) continue;
    const rest = entry.slice('/node_modules/'.length);
    if (!rest || rest.startsWith('.') || rest.startsWith('@')) continue;
    moduleNames.add(rest.split('/')[0]);
  }
  const allowedModules = new Set(['iconv-lite', 'jschardet', 'safer-buffer']);
  const unexpectedModules = [...moduleNames].filter((name) => !allowedModules.has(name));
  return { checks, forbidden, entryCount: normalized.length, modules: [...moduleNames], unexpectedModules };
}

async function main() {
  const pkg = await readJson(path.join(projectRoot, 'package.json'));
  const electronPkg = await readJson(path.join(projectRoot, 'node_modules', 'electron', 'package.json'));
  const version = pkg.version || '1.0.0';
  const electronVersion = electronPkg.version;
  const year = new Date().getFullYear();

  if (process.platform !== 'darwin') {
    warn(`当前系统为 ${process.platform}；本脚本面向 macOS (${TARGET_PLATFORM}-${TARGET_ARCH}) 打包，继续尝试。`);
  }

  // 1. Renderer + Electron bundles.
  await ensureWebBuild();
  await buildElectron();

  if (!existsSync(path.join(distElectronDir, 'main.cjs')) || !existsSync(path.join(distElectronDir, 'preload.cjs'))) {
    throw new Error('dist-electron 构建产物缺失，无法打包。');
  }

  // 2. Electron download source. Official releases are the default; set
  // ELECTRON_MIRROR to use a mirror when GitHub is slow.
  log(`Electron 下载源: ${process.env.ELECTRON_MIRROR || '官方 GitHub Releases'}`);
  log(`目标: ${APP_NAME} ${version} · Electron ${electronVersion} · ${TARGET_PLATFORM}/${TARGET_ARCH}`);

  const iconExists = existsSync(iconPath);
  if (iconExists) log(`应用图标: ${path.relative(projectRoot, iconPath)}`);
  else warn('未找到 build/icon.icns，将使用 Electron 默认图标');

  await fsp.mkdir(releaseDir, { recursive: true });

  // 3. Package the .app.
  const appPaths = await packager({
    dir: projectRoot,
    out: releaseDir,
    name: APP_NAME,
    appVersion: version,
    buildVersion: version,
    electronVersion,
    platform: TARGET_PLATFORM,
    arch: TARGET_ARCH,
    appBundleId: APP_BUNDLE_ID,
    appCategoryType: APP_CATEGORY,
    appCopyright: `© ${year} ${APP_NAME}`,
    executableName: APP_NAME,
    icon: iconExists ? iconPath : undefined,
    asar: true,
    overwrite: true,
    prune: true,
    ignore: IGNORE_PATTERNS,
    // Ship license/notice files next to app.asar so the distributed bundle
    // carries the MIT license and third-party notices.
    extraResource: [
      path.join(projectRoot, 'LICENSE'),
      path.join(projectRoot, 'THIRD_PARTY_NOTICES.md'),
      path.join(projectRoot, 'licenses'),
    ],
    extendInfo: {
      CFBundleDocumentTypes: [
        {
          CFBundleTypeName: '文本文件',
          CFBundleTypeRole: 'Viewer',
          LSHandlerRank: 'Alternate',
          LSItemContentTypes: [
            'public.plain-text',
            'public.text',
            'public.source-code',
            'public.json',
            'public.xml',
            'public.comma-separated-values-text',
          ],
        },
      ],
    },
  });

  const expectedAppPath = path.join(releaseDir, `${APP_NAME}-${TARGET_PLATFORM}-${TARGET_ARCH}`, `${APP_NAME}.app`);
  // @electron/packager returns the generated output directories, not the .app
  // bundle path, so resolve the bundle explicitly (and fall back to its list).
  const appPath =
    [expectedAppPath, ...appPaths].find(
      (candidate) => typeof candidate === 'string' && candidate.endsWith('.app') && existsSync(candidate),
    ) ?? expectedAppPath;
  if (!existsSync(appPath)) {
    throw new Error(`打包完成但未找到 .app：${appPath}（packager 返回：${appPaths.join(', ')}）`);
  }
  const appStat = await runCapture('du', ['-sk', appPath]).catch(() => ({ stdout: '' }));
  const appSizeKb = Number.parseInt(appStat.stdout.trim().split(/\s+/)[0] || '0', 10);
  log(`✓ .app 已生成: ${path.relative(projectRoot, appPath)}${appSizeKb ? `（${formatBytes(appSizeKb * 1024)}）` : ''}`);

  // 4. Verify bundle metadata, asar contents and icon.
  const resourcesDir = path.join(appPath, 'Contents', 'Resources');
  const asarPath = path.join(resourcesDir, 'app.asar');
  const plistPath = path.join(appPath, 'Contents', 'Info.plist');
  const plist = await readPlist(plistPath);
  const asarCheck = checkAsarContents(asarPath);

  log('验证 app.asar 内容:');
  for (const [name, ok] of Object.entries(asarCheck.checks)) {
    log(`  ${ok ? '✓' : '✗'} ${name}`);
  }
  const presentForbidden = Object.entries(asarCheck.forbidden).filter(([, present]) => present).map(([name]) => name);
  if (presentForbidden.length > 0) {
    warn(`app.asar 中包含预期之外的文件：${presentForbidden.join(', ')}`);
  } else {
    log(`  ✓ 未包含源码/测试/文档/构建脚本（共 ${asarCheck.entryCount} 个条目）`);
  }
  if (asarCheck.unexpectedModules.length > 0) {
    warn(`app.asar 中包含预期之外的生产依赖：${asarCheck.unexpectedModules.join(', ')}`);
  } else {
    log(`  ✓ 生产依赖仅为: ${asarCheck.modules.join(', ')}`);
  }
  const requiredOk = Object.values(asarCheck.checks).every(Boolean);
  if (!requiredOk) {
    const missing = Object.entries(asarCheck.checks)
      .filter(([, ok]) => !ok)
      .map(([name]) => name);
    throw new Error(`app.asar 缺少必要内容：${missing.join(', ')}（打包结果不可用）`);
  }

  const plistSummary = plist
    ? {
        CFBundleIdentifier: plist.CFBundleIdentifier,
        CFBundleName: plist.CFBundleName,
        CFBundleDisplayName: plist.CFBundleDisplayName,
        CFBundleShortVersionString: plist.CFBundleShortVersionString,
        CFBundleIconFile: plist.CFBundleIconFile,
        LSApplicationCategoryType: plist.LSApplicationCategoryType,
        CFBundleDocumentTypes: Array.isArray(plist.CFBundleDocumentTypes)
          ? plist.CFBundleDocumentTypes.map((d) => d?.CFBundleTypeName)
          : undefined,
      }
    : null;
  log('Info.plist:', JSON.stringify(plistSummary));
  const iconFile = plist?.CFBundleIconFile;
  const iconInBundle = iconFile
    ? existsSync(path.join(resourcesDir, iconFile.endsWith('.icns') ? iconFile : `${iconFile}.icns`))
    : false;
  log(`  ${iconInBundle ? '✓' : '✗'} 图标资源${iconFile ? ` ${iconFile}` : ''}`);
  if (iconExists && !iconInBundle) warn('图标已指定但未在 Resources 中找到，请检查打包结果。');

  // License / notice files copied via extraResource so the distributed app
  // carries the MIT license and third-party notices.
  const noticeChecks = [
    'LICENSE',
    'THIRD_PARTY_NOTICES.md',
    path.join('licenses', 'Inter-OFL-1.1.txt'),
    path.join('licenses', 'JetBrainsMono-OFL-1.1.txt'),
  ];
  for (const rel of noticeChecks) {
    const present = existsSync(path.join(resourcesDir, rel));
    log(`  ${present ? '✓' : '✗'} 许可文件 ${rel}`);
    if (!present) throw new Error(`应用包缺少许可文件：Contents/Resources/${rel}`);
  }

  // 4.5 Re-sign the bundle ad-hoc.
  // @electron/packager writes our Info.plist, icon and resources *after*
  // Electron's linker signature, which leaves the bundle seal invalid
  // ("code has no resources but signature indicates they must be present").
  // Finder / `open` refuse to launch such a bundle, while re-signing the whole
  // bundle ad-hoc restores a valid seal so double-click works on this Mac.
  let adHocSigned = false;
  try {
    await runCapture('codesign', ['--force', '--deep', '--sign', '-', appPath]);
    adHocSigned = true;
    log('✓ 已完成 ad-hoc 重签名（bundle 签名与 Info.plist / 资源一致）');
  } catch (error) {
    warn(`ad-hoc 重签名失败（.app 可能无法通过访达双击打开）: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (adHocSigned) {
    try {
      await runCapture('codesign', ['--verify', '--deep', '--strict', appPath]);
      log('  ✓ codesign --verify --deep --strict 通过');
    } catch (error) {
      warn(`codesign 校验未通过: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  // 5. Signature status (informational; no Developer ID configured).
  let signatureInfo = '未签名';
  try {
    const { stderr } = await runCapture('codesign', ['-dv', '--verbose=2', appPath]);
    const authority = /Authority=(.+)/.exec(stderr)?.[1]?.trim();
    const signature = /Signature=(.+)/.exec(stderr)?.[1]?.trim();
    const identifier = /Identifier=(.+)/.exec(stderr)?.[1]?.trim();
    signatureInfo = [signature && `Signature=${signature}`, authority && `Authority=${authority}`, identifier && `Identifier=${identifier}`]
      .filter(Boolean)
      .join(' · ') || '已签名（详情未知）';
  } catch {
    signatureInfo = '未签名或无法读取签名信息';
  }
  log(`签名: ${signatureInfo}`);

  // 6. ZIP (ditto keeps symlinks, permissions and extended attributes).
  const zipPath = path.join(releaseDir, `${APP_NAME}-${version}-macOS-${TARGET_ARCH}.zip`);
  await fsp.rm(zipPath, { force: true });
  await run('ditto', ['-c', '-k', '--keepParent', appPath, zipPath]);
  const zipStat = await fsp.stat(zipPath);
  log(`✓ ZIP 已生成: ${path.relative(projectRoot, zipPath)}（${formatBytes(zipStat.size)}）`);

  // 7. DMG (best effort; failure never blocks the .app / zip deliverable).
  const dmgPath = path.join(releaseDir, `${APP_NAME}-${version}-macOS-${TARGET_ARCH}.dmg`);
  const stagingDir = path.join(releaseDir, '.dmg-staging');
  let dmgOk = false;
  try {
    await fsp.rm(stagingDir, { recursive: true, force: true });
    await fsp.mkdir(stagingDir, { recursive: true });
    await run('ditto', [appPath, path.join(stagingDir, `${APP_NAME}.app`)]);
    await fsp.symlink('/Applications', path.join(stagingDir, 'Applications'));
    await fsp.rm(dmgPath, { force: true });
    await runCapture('hdiutil', [
      'create',
      '-volname',
      APP_NAME,
      '-srcfolder',
      stagingDir,
      '-ov',
      '-format',
      'UDZO',
      dmgPath,
    ]);
    const dmgStat = await fsp.stat(dmgPath);
    log(`✓ DMG 已生成: ${path.relative(projectRoot, dmgPath)}（${formatBytes(dmgStat.size)}）`);
    dmgOk = true;
  } catch (error) {
    warn(`生成 DMG 失败（不影响 .app 与 zip）: ${error instanceof Error ? error.message : String(error)}`);
  } finally {
    await fsp.rm(stagingDir, { recursive: true, force: true }).catch(() => {});
  }

  // 8. Checksums for the release artifacts.
  const checksumPath = path.join(releaseDir, 'SHA256SUMS');
  const artifactPaths = [zipPath, ...(dmgOk ? [dmgPath] : [])];
  const checksumLines = [];
  for (const artifact of artifactPaths) {
    const digest = createHash('sha256').update(await fsp.readFile(artifact)).digest('hex');
    checksumLines.push(`${digest}  ${path.basename(artifact)}`);
  }
  await fsp.writeFile(checksumPath, `${checksumLines.join('\n')}\n`, 'utf8');
  log(`✓ SHA256SUMS 已生成: ${path.relative(projectRoot, checksumPath)}`);

  // 9. Summary.
  console.log('\n══════════════════════════════════════════════════════════');
  console.log(` ${APP_NAME} ${version} 打包完成`);
  console.log('══════════════════════════════════════════════════════════');
  console.log(` .app : ${appPath}`);
  console.log(` ZIP  : ${zipPath} (${formatBytes(zipStat.size)})`);
  console.log(` DMG  : ${dmgOk ? `${dmgPath} (${formatBytes((await fsp.stat(dmgPath)).size)})` : '未生成（不阻塞）'}`);
  console.log(` SHA  : ${checksumPath}`);
  console.log(` 签名 : ${signatureInfo}`);
  console.log(' 启动 : open "' + appPath + '"');
  console.log(' 提示 : 未配置 Developer ID 与公证；本机可直接启动。');
  console.log('        分发到其他 Mac 时若被 Gatekeeper 拦截，需 Developer ID 签名 + 公证，');
  console.log('        或临时执行 xattr -dr com.apple.quarantine <app>（右键“打开”亦可）。');
  console.log('══════════════════════════════════════════════════════════\n');
}

main().catch((error) => {
  console.error('[package] ✗ 打包失败:', error);
  process.exitCode = 1;
});
