import { defineConfig } from 'vite';

export default defineConfig({
  // Relative paths, so the build works under any GitHub Pages sub-folder.
  base: './',
  build: {
    target: 'es2022',
    // Rapier embeds its WebAssembly in the script: about 1.8 MB once compressed.
    chunkSizeWarningLimit: 5200,
  },
});
