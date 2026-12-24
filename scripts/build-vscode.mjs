// Writes dist/secondcoat-vscode.vsix: the extension, installable in VS Code, Cursor and the like.
import { execFileSync } from 'node:child_process';
import { stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = fileURLToPath(new URL('../', import.meta.url));
const at = root + 'packages/vscode';
const overlay = await build({
  entryPoints: [root + 'packages/overlay/src/boot.ts'],
  bundle: true, write: false, format: 'iife', target: 'es2022', minify: true, charset: 'utf8', legalComments: 'none',
});
await build({
  entryPoints: [at + '/src/extension.ts'], outfile: at + '/dist/extension.js',
  bundle: true, format: 'cjs', platform: 'node', target: 'node20', external: ['vscode'], minify: true, charset: 'utf8',
  define: { __OVERLAY__: JSON.stringify(overlay.outputFiles[0].text) },
});
const file = root + 'dist/secondcoat-vscode.vsix';
execFileSync(process.execPath, [root + 'node_modules/@vscode/vsce/vsce', 'package', '--no-dependencies', '--allow-missing-repository', '--out', file], { cwd: at, stdio: ['ignore', 'ignore', 'inherit'] });
console.log('dist/secondcoat-vscode.vsix', ((await stat(file)).size / 1024).toFixed(0) + ' KB');
