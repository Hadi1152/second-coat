// Writes dist/demo.html: the whole demo in one file, no server needed.
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const root = fileURLToPath(new URL('../', import.meta.url));
const { outputFiles } = await build({
  entryPoints: [root + 'apps/demo/src/main.ts'],
  bundle: true, write: false, format: 'esm', target: 'es2022', charset: 'utf8',
  loader: { '.html': 'text' },
});
const page = await readFile(root + 'apps/demo/index.html', 'utf8');
const js = outputFiles[0].text.replaceAll('</script', '<\\/script');
await mkdir(root + 'dist', { recursive: true });
await writeFile(root + 'dist/demo.html', page.replace('/*SCRIPT*/', () => js));
console.log('dist/demo.html', (js.length / 1024).toFixed(1) + ' KB of script');
