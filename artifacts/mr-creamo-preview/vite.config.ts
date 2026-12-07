import path from 'path';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig, loadEnv } from 'vite';

import runtimeErrorOverlay from '@replit/vite-plugin-runtime-error-modal';

const envDir = path.resolve(import.meta.dirname, '..', '..');
const localEnv = loadEnv('production', envDir, '');
const rawPort = process.env.PORT ?? localEnv.LOCAL_FRONTEND_PORT;
const port = rawPort === undefined ? undefined : Number(rawPort);

if (port !== undefined && (!Number.isInteger(port) || port < 1 || port > 65535)) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

const basePath = process.env.BASE_PATH ?? '/';
const apiProxyTarget = process.env.API_PROXY_TARGET ?? localEnv.API_PROXY_TARGET;

export default defineConfig(async ({ command }) => {
  if (command === 'serve' && !apiProxyTarget) {
    throw new Error('API_PROXY_TARGET must be configured for local API access.');
  }

  const apiProxy = apiProxyTarget
    ? { '/api': { target: apiProxyTarget, changeOrigin: true } }
    : undefined;

  return {
    base: basePath,
    plugins: [
      react(),
      tailwindcss({ optimize: false }),
      runtimeErrorOverlay(),
      ...(process.env.NODE_ENV !== 'production' &&
      process.env.REPL_ID !== undefined
        ? [
            await import('@replit/vite-plugin-cartographer').then((m) =>
              m.cartographer({
                root: path.resolve(import.meta.dirname, '..'),
              }),
            ),
            await import('@replit/vite-plugin-dev-banner').then((m) =>
              m.devBanner(),
            ),
          ]
        : []),
    ],
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, 'src'),
        '@assets': path.resolve(
          import.meta.dirname,
          '..',
          '..',
          'attached_assets',
        ),
      },
      dedupe: ['react', 'react-dom'],
    },
    root: path.resolve(import.meta.dirname),
    // One shared .env at the repository root (VITE_* variables are the only ones exposed to the browser).
    envDir,
    build: {
      outDir: path.resolve(import.meta.dirname, 'dist/public'),
      emptyOutDir: true,
    },
    server: {
      ...(port === undefined ? {} : { port, strictPort: true }),
      host: '0.0.0.0',
      allowedHosts: true,
      fs: {
        strict: true,
      },
      proxy: apiProxy,
    },
    preview: {
      ...(port === undefined ? {} : { port }),
      host: '0.0.0.0',
      allowedHosts: true,
      proxy: apiProxy,
    },
  };
});
