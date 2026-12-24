// Writes dist/secondcoat-windows.zip: two files to double-click, one for VS Code and one without it.
import { execFileSync } from 'node:child_process';
import { cp, mkdir, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const at = root + 'dist/secondcoat-windows';
await mkdir(at + '/dist', { recursive: true });
await cp(root + 'secondcoat.cmd', at + '/secondcoat.cmd');
await cp(root + 'install-vscode.cmd', at + '/install-vscode.cmd');
await cp(root + 'dist/secondcoat-vscode.vsix', at + '/dist/secondcoat-vscode.vsix');
await cp(root + 'dist/secondcoat.mjs', at + '/dist/secondcoat.mjs');
await cp(root + 'LICENSE', at + '/LICENSE.txt');
// tar on Windows writes zip files too. Elsewhere there is zip.
const zip = root + 'dist/secondcoat-windows.zip';
if (process.platform === 'win32') execFileSync('tar', ['-a', '-cf', zip, '-C', root + 'dist', 'secondcoat-windows']);
else execFileSync('zip', ['-qr', zip, 'secondcoat-windows'], { cwd: root + 'dist' });
await rm(at, { recursive: true });
console.log('dist/secondcoat-windows.zip');
