#!/usr/bin/env node
/**
 * DiffCompare development runner:
 *   1. esbuild the Electron main/preload into dist-electron/
 *   2. start the Vite dev server on port 5299 (override with
 *      DIFFCOMPARE_DEV_PORT; falls back to the next free port when busy)
 *   3. launch Electron pointing at VITE_DEV_SERVER_URL (with
 *      ELECTRON_RUN_AS_NODE removed — the harness environment sets it to 1)
 *   4. tear everything down cleanly on exit / Ctrl+C
 *
 * Extra CLI arguments are forwarded to Electron, e.g.:
 *   npm run dev -- --open-left=examples/release-notes-v2.4.md --open-right=examples/release-notes-v2.5.md
 */

import { spawn } from 'node:child_process';
import { once } from 'node:events';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import electronPath from 'electron';
import { createServer } from 'vite';
import { buildElectron, projectRoot } from './build-electron.mjs';

/**
 * 5173 is commonly taken by other local projects, so DiffCompare uses an
 * uncommon default port. `DIFFCOMPARE_DEV_PORT` overrides it; Vite itself is
 * allowed to pick the next free port (strictPort: false) and Electron is then
 * pointed at the URL Vite actually resolved.
 */
const DEFAULT_DEV_PORT = 5299;
const forwardedArgs = process.argv.slice(2);

function resolveDevPort() {
  const raw = process.env.DIFFCOMPARE_DEV_PORT;
  if (raw !== undefined && raw !== '') {
    const parsed = Number.parseInt(raw, 10);
    if (Number.isInteger(parsed) && parsed >= 1024 && parsed <= 65535) return parsed;
    console.warn(`[dev] 忽略无效的 DIFFCOMPARE_DEV_PORT="${raw}"，改用默认端口 ${DEFAULT_DEV_PORT}`);
  }
  return DEFAULT_DEV_PORT;
}

let viteServer = null;
let electronChild = null;
let shuttingDown = false;

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Environment for child processes: never inherit ELECTRON_RUN_AS_NODE. */
function electronEnv(extra = {}) {
  const env = { ...process.env, ...extra };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.ELECTRON_NO_ATTACH_CONSOLE;
  return env;
}

function killElectron(signal) {
  if (!electronChild || electronChild.exitCode !== null || electronChild.killed) return;
  try {
    electronChild.kill(signal);
  } catch {
    /* already gone */
  }
}

async function shutdown(code = 0, signal = 'SIGTERM') {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log('\n[dev] 正在关闭开发环境…');
  const child = electronChild;
  if (child && child.exitCode === null) {
    killElectron(signal);
    await Promise.race([once(child, 'exit').catch(() => {}), delay(1800)]);
    if (child.exitCode === null) {
      try {
        child.kill('SIGKILL');
      } catch {
        /* ignore */
      }
    }
  }
  if (viteServer) {
    try {
      await viteServer.close();
    } catch {
      /* ignore */
    }
    viteServer = null;
  }
  process.exit(code);
}

process.on('SIGINT', () => void shutdown(0, 'SIGINT'));
process.on('SIGTERM', () => void shutdown(0, 'SIGTERM'));

async function main() {
  if (typeof electronPath !== 'string' || !electronPath) {
    throw new Error('未找到 Electron 可执行文件，请先运行 npm install。');
  }

  // 1. Build Electron main + preload first so Electron always starts with the
  //    latest runtime code (renderer hot-reloads through Vite).
  await buildElectron();

  // 2. Start Vite.
  const requestedPort = resolveDevPort();
  try {
    viteServer = await createServer({
      root: projectRoot,
      server: { port: requestedPort, strictPort: false },
      clearScreen: false,
      logLevel: 'warn',
    });
    await viteServer.listen();
  } catch (error) {
    console.error(`[dev] 无法启动 Vite 开发服务器（请求端口 ${requestedPort}）：`, error instanceof Error ? error.message : error);
    console.error(`[dev] 可通过 DIFFCOMPARE_DEV_PORT=<端口> npm run dev 指定其他端口后重试。`);
    if (viteServer) {
      try {
        await viteServer.close();
      } catch {
        /* ignore */
      }
      viteServer = null;
    }
    process.exitCode = 1;
    return;
  }

  const localUrls = viteServer.resolvedUrls?.local ?? [];
  const devUrl = (localUrls[0] || `http://localhost:${requestedPort}/`).replace(/\/+$/, '');
  let actualPort = requestedPort;
  try {
    const parsed = new URL(devUrl);
    actualPort = Number.parseInt(parsed.port || (parsed.protocol === 'https:' ? '443' : '80'), 10);
  } catch {
    /* keep requested port for logging */
  }
  if (actualPort !== requestedPort) {
    console.log(`[dev] 端口 ${requestedPort} 被占用，Vite 已改用 ${actualPort}`);
  }
  console.log(`[dev] Vite 已就绪: ${devUrl}`);

  // 3. Launch Electron with a clean environment.
  console.log(`[dev] 启动 Electron${forwardedArgs.length ? `（参数: ${forwardedArgs.join(' ')}）` : ''}…`);
  const child = spawn(electronPath, ['.', ...forwardedArgs], {
    cwd: projectRoot,
    env: electronEnv({ VITE_DEV_SERVER_URL: devUrl, NODE_ENV: 'development' }),
    stdio: 'inherit',
  });
  electronChild = child;

  child.on('error', (error) => {
    console.error('[dev] 启动 Electron 失败:', error);
    void shutdown(1);
  });

  child.on('exit', (code, signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`\n[dev] Electron 已退出（code=${code ?? 0}${signal ? `, signal=${signal}` : ''}），正在关闭 Vite…`);
    (async () => {
      if (viteServer) {
        try {
          await viteServer.close();
        } catch {
          /* ignore */
        }
        viteServer = null;
      }
      process.exit(code ?? 0);
    })();
  });
}

main().catch((error) => {
  console.error('[dev] 启动失败:', error);
  process.exitCode = 1;
});
