import { fileURLToPath } from 'node:url';
import tailwind from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const p = (rel: string) => fileURLToPath(new URL(rel, import.meta.url));

/**
 * Libraries change far less often than the admin: in chunks of their own, a release of the admin
 * leaves them in the browser cache. Grouped by what loads together. Base UI is left out: split by
 * route, the first screen loads only the components it renders (about 30 KB gzip less).
 */
const VENDOR_CHUNKS: Record<string, RegExp> = {
  react: /node_modules\/(react|react-dom|scheduler)\//,
  tanstack: /node_modules\/@tanstack\//,
  kit: /node_modules\/(cn|class-variance-authority|lucide-react)\//,
  zod: /node_modules\/zod\//,
  i18n: /node_modules\/(i18next|react-i18next)\//,
};

export default defineConfig({
  plugins: [react(), tailwind()],
  build: {
    rollupOptions: {
      output: {
        manualChunks: (id: string) => Object.entries(VENDOR_CHUNKS).find(([, pattern]) => pattern.test(id))?.[0],
      },
    },
  },
  resolve: {
    // `@/` is the import alias of the shadcn components (components.json, tsconfig.json). How the
    // storefront draws a button comes from its source, so the preview draws the same.
    alias: {
      '@': p('./src'),
      '@vizbl/runtime/look': p('../runtime/src/look.ts'),
      // The dev stand runs the server from its sources; they name each other by package.
      '@vizbl/app-id': p('../app-id/src/index.ts'),
      '@vizbl/template': p('../template/src/index.ts'),
      '@vizbl/preset': p('../preset/src/index.ts'),
      '@vizbl/runtime/model': p('../runtime/src/model.ts'),
      '@vizbl/cloud': p('../cloud/src/index.ts'),
      '@vizbl/sample-service': p('../sample-service/src/index.ts'),
      '@vizbl/local-db': p('../local-db/src/index.ts'),
    },
    dedupe: ['react', 'react-dom', '@tanstack/react-query'],
  },
  // The dev stand loads the server's sources and serves the storefront runtime from its own.
  ssr: { external: ['pg'] },
  server: { port: 5179, strictPort: true, fs: { allow: [p('../..')] } },
});
