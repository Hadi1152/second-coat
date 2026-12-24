// Writes dist/secondcoat.mjs: the whole tool in one file, the page script included. No dependencies.
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { copyFile, mkdir, readFile } from 'node:fs/promises';

const root = fileURLToPath(new URL('../', import.meta.url));
const overlay = await build({
  entryPoints: [root + 'packages/overlay/src/boot.ts'],
  bundle: true, write: false, format: 'iife', target: 'es2022', minify: true, charset: 'utf8', legalComments: 'none',
});
const { version } = JSON.parse(await readFile(root + 'packages/cli/package.json', 'utf8'));
await mkdir(root + 'dist', { recursive: true });
const out = await build({
  entryPoints: [root + 'packages/cli/src/index.ts'],
  outfile: root + 'dist/secondcoat.mjs',
  bundle: true, format: 'esm', platform: 'node', target: 'node22', minify: true, metafile: true, charset: 'utf8',
  define: { __OVERLAY__: JSON.stringify(overlay.outputFiles[0].text), __VERSION__: JSON.stringify(version) },
  banner: { js: '#!/usr/bin/env node' },
});
const [file, { bytes }] = Object.entries(out.metafile.outputs)[0];
console.log(file, (bytes / 1024).toFixed(0) + ' KB');
await mkdir(root + 'packages/cli/dist', { recursive: true });
await copyFile(root + 'dist/secondcoat.mjs', root + 'packages/cli/dist/secondcoat.mjs');
// dist/secondcoat.tgz: for `npm install -g`, which gives the `secondcoat` command in every folder.
const { execFileSync } = await import('node:child_process');
const { rename, readdir } = await import('node:fs/promises');
execFileSync('npm', ['pack', '--pack-destination', root + 'dist'], { cwd: root + 'packages/cli', stdio: 'ignore', shell: process.platform === 'win32' });
const packed = (await readdir(root + 'dist')).find((f) => /^secondcoat-\d.*\.tgz$/.test(f));
await rename(root + 'dist/' + packed, root + 'dist/secondcoat.tgz');
console.log('dist/secondcoat.tgz');
