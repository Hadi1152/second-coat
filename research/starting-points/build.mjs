// Writes dist/starting-points.html: the 24 starting points on one design, for review by eye.
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const here = new URL('.', import.meta.url);
const root = new URL('../../', here);
const bundled = await build({
  stdin: {
    contents: `import { STARTING_POINTS, toPalette, toHex } from './packages/core/src/index.ts';
      export default STARTING_POINTS.map(({ id, mode, taste }) => ({ id, mode,
        c: Object.fromEntries(Object.entries(toPalette(taste, mode)).map(([k, v]) => [k, toHex(v)])) }));`,
    resolveDir: fileURLToPath(new URL('.', root)),
    loader: 'ts',
  },
  bundle: true, write: false, format: 'esm',
});
const { default: data } = await import(
  'data:text/javascript;base64,' + Buffer.from(bundled.outputFiles[0].text).toString('base64')
);
const template = await readFile(new URL('template.html', here), 'utf8');
const rows = data.map((d) => '  ' + JSON.stringify(d)).join(',\n');
await mkdir(new URL('dist/', root), { recursive: true });
await writeFile(new URL('dist/starting-points.html', root), template.replace('/*SETS*/', () => rows));
console.log('dist/starting-points.html');
