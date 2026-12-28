import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = fileURLToPath(new URL('.', import.meta.url));
const repoRoot = fileURLToPath(new URL('..', import.meta.url));

// Media is read through the R2 Worker in cloud deployments. Keep the source
// files available to Vite dev and Nest's local all-in-one server.
function webPublicAssets() {
  return {
    name: 'vcraft-web-public-assets',
    apply: 'build',
    generateBundle() {
      for (const directory of ['fonts', 'catalog-white']) {
        for (const entry of readdirSync(join(root, 'public', directory), { withFileTypes: true })) {
          if (!entry.isFile()) continue;
          this.emitFile({
            type: 'asset',
            fileName: directory + '/' + entry.name,
            source: readFileSync(join(root, 'public', directory, entry.name)),
          });
        }
      }
      this.emitFile({ type: 'asset', fileName: 'films/xem-thu.html',
        source: readFileSync(join(root, 'public/films/xem-thu.html')) });
    },
  };
}

export default defineConfig(({ mode, command }) => {
  const env = { ...loadEnv(mode, repoRoot, ''), ...process.env };
  const host = ['0.0.0.0', '::'].includes(env.HOST) ? '127.0.0.1' : env.HOST || '127.0.0.1';
  const target = `http://${host.includes(':') ? `[${host}]` : host}:${env.PORT || 3000}`;
  return {
    root,
    publicDir: command === 'build' ? false : 'public',
    plugins: [react(), webPublicAssets()],
    esbuild: { tsconfigRaw: { compilerOptions: {} } },
    server: {
      host: '127.0.0.1',
      port: 5173,
      strictPort: true,
      proxy: { '/api': target, '/art': target, '/uploads': target, '/qr': target },
    },
    build: {
      outDir: 'dist',
      emptyOutDir: true,
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (!id.includes('node_modules')) return;
            if (id.includes('leaflet')) return 'leaflet-vendor';
            if (id.includes('lucide-react')) return 'icons-vendor';
            if (id.includes('react-dom') || id.includes('react-router') || id.includes('/react/') || id.includes('\\react\\')) {
              return 'react-vendor';
            }
          },
        },
      },
    },
  };
});
