import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react-swc';

/**
 * The production CSP in index.html intentionally disallows inline scripts.
 * Vite's React refresh preamble is injected inline during `vite dev`, so the
 * meta tag is stripped from the dev server only.
 */
function relaxCspInDev(): Plugin {
  return {
    name: 'diffcompare:relax-csp-in-dev',
    apply: 'serve',
    transformIndexHtml(html) {
      return html.replace(/<meta\s+http-equiv="Content-Security-Policy"[\s\S]*?\/>/i, '');
    },
  };
}

export default defineConfig({
  plugins: [react(), relaxCspInDev()],
  base: './',
  server: {
    // 5173 is a very common dev-server port and is frequently occupied by
    // other local projects; use a dedicated port (overridable) and allow Vite
    // to fall forward to the next free one. `scripts/dev.mjs` reads the
    // resolved URL so Electron always connects to the right port.
    port: Number(process.env.DIFFCOMPARE_DEV_PORT) || 5299,
    strictPort: false,
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'chrome140',
    sourcemap: false,
  },
});
