import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { rm } from 'node:fs/promises';

const root = fileURLToPath(new URL('../', import.meta.url));
await rm(root + 'dist', { recursive: true, force: true });
// Proof that core is pure: "neutral" fails the build if it ever imports a Node built-in.
const { metafile } = await build({
  entryPoints: [root + 'packages/core/src/index.ts'],
  outfile: root + 'dist/core.js',
  bundle: true, format: 'esm', platform: 'neutral', target: 'es2022', minify: true, metafile: true,
});
for (const [file, out] of Object.entries(metafile.outputs)) console.log(file, (out.bytes / 1024).toFixed(1) + ' KB');
await import('../research/starting-points/build.mjs');
await import('./build-demo.mjs');
await import('./build-cli.mjs');
await import('./build-vscode.mjs');
await import('./build-windows.mjs');
