import { defineConfig, type Plugin } from 'vite';

/** When this was built, such as "27 Dec 08:15" UTC. The live site also serves it as version.json. */
const version = new Date().toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' }).replace(',', '');

const versionFile: Plugin = {
  name: 'version-file',
  apply: 'build',
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ version }) });
  },
};

export default defineConfig({
  // Relative paths, so the build works under any GitHub Pages sub-folder.
  base: './',
  define: { __VERSION__: JSON.stringify(version) },
  plugins: [versionFile],
  build: {
    target: 'es2022',
    // Rapier embeds its WebAssembly in the script: about 1.8 MB once compressed.
    chunkSizeWarningLimit: 5200,
  },
});
