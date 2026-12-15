#!/usr/bin/env node
/**
 * Start the production build in Electron.
 *
 * Unlike `electron .`, this launcher strips `ELECTRON_RUN_AS_NODE` (some
 * harness environments set it globally), so Electron is guaranteed to start
 * in GUI mode. Extra arguments are forwarded to Electron, e.g.:
 *
 *   npm start -- --open-left=examples/release-notes-v2.4.md --open-right=examples/release-notes-v2.5.md
 */

import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import electronPath from 'electron';
import { existsSync } from 'node:fs';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const forwardedArgs = process.argv.slice(2);

if (typeof electronPath !== 'string' || !electronPath) {
  console.error('未找到 Electron 可执行文件，请先运行 npm install。');
  process.exit(1);
}

const required = [
  path.join(projectRoot, 'dist', 'index.html'),
  path.join(projectRoot, 'dist-electron', 'main.cjs'),
  path.join(projectRoot, 'dist-electron', 'preload.cjs'),
];
const missing = required.filter((file) => !existsSync(file));
if (missing.length > 0) {
  console.error('构建产物不完整，请先运行 `npm run build`：');
  for (const file of missing) console.error(`  - ${path.relative(projectRoot, file)}`);
  process.exit(1);
}

const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
delete env.ELECTRON_NO_ATTACH_CONSOLE;
delete env.VITE_DEV_SERVER_URL;

const child = spawn(electronPath, ['.', ...forwardedArgs], {
  cwd: projectRoot,
  env,
  stdio: 'inherit',
});

child.on('error', (error) => {
  console.error('启动 Electron 失败:', error);
  process.exit(1);
});
child.on('exit', (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  else process.exit(code ?? 0);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    if (!child.killed) child.kill(signal);
  });
}
