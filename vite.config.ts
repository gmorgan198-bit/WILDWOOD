import { defineConfig } from 'vite';

export default defineConfig({
  // Relative paths, so the build works under any GitHub Pages sub-folder.
  base: './',
  build: {
    target: 'es2022',
    // three.js alone is over Vite's default 500 kB warning.
    chunkSizeWarningLimit: 900,
  },
});
