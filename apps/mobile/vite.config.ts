import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import { pieceKeys, pieceKeysInCode } from '../../scripts/vue-piece-keys.mjs';

const fromHere = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const pkg = JSON.parse(readFileSync(fromHere('../../package.json'), 'utf-8')) as {
  version: string;
  author?: { name?: string; email?: string } | string;
  license?: string;
};
const author = typeof pkg.author === 'object' ? pkg.author : { name: pkg.author };

// The phone app. `webDir` of Capacitor is `dist`. In a desktop browser the app talks to the desktop's server
// (port 3002, or the address in MOBILE_API_TARGET) through this proxy, so a screen can be developed in a phone-sized browser window.
const apiTarget = process.env.MOBILE_API_TARGET || 'http://localhost:3002';

export default defineConfig({
  // Each element named by a translation carries its key (data-key), and each `label: t(…)` of the code its `labelKey`:
  // they name the design system's pieces (src/piece.ts).
  plugins: [
    pieceKeysInCode(),
    vue({ template: { compilerOptions: { nodeTransforms: [pieceKeys] } } }),
  ],
  // The app's version, written by the release process in the repository's package.json, and what the "À propos" page
  // shows with it, as the desktop's build injects them.
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __APP_BUILD_TIMESTAMP__: JSON.stringify(new Date().toISOString()),
    __APP_AUTHOR_NAME__: JSON.stringify(author.name ?? ''),
    __APP_AUTHOR_EMAIL__: JSON.stringify(author.email ?? ''),
    __APP_LICENSE__: JSON.stringify(pkg.license ?? ''),
  },
  resolve: {
    // The SVG files of the desktop's icon set, imported from the same files (one source).
    alias: { '@icons': fromHere('../../src/icons') },
  },
  server: {
    port: 5174,
    // The desktop's icons (`@icons`) live outside this folder.
    fs: { allow: ['../..'] },
    proxy: {
      '/api': apiTarget,
      '/uploads': apiTarget,
      '/data': apiTarget,
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2022',
    // The app loads from the APK, not the network; the limit sits above today's ~1.35 MB main chunk to flag marked growth only.
    chunkSizeWarningLimit: 1400,
    rollupOptions: {
      treeshake: {
        // @ionic/core declares no `sideEffects`, so every component @ionic/vue imports was kept, used or not.
        // A component file only defines its element when its defineCustomElement is called, so unused ones can go.
        moduleSideEffects: (id) =>
          !/[\\/]@ionic[\\/]core[\\/]components[\\/]ion-[^\\/]+\.js$/.test(id),
      },
    },
  },
});
