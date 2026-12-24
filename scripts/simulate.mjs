// pnpm simulate: prints the table kept in research/RESULTS.md
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url));
const { outputFiles } = await build({
  entryPoints: [root + 'research/simulate.ts'], bundle: true, write: false, format: 'esm', platform: 'node',
});
const { simulate } = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].text).toString('base64'));
const pct = (x) => (x * 100).toFixed(1) + '%';
console.log('| Session | Slips | Beats random palettes (median) | Worst quarter | Hue error | "Neither" per session |\n|---|---|---|---|---|---|');
for (const [name, o] of [
  ['12 rounds', { slips: 0 }], ['12 rounds', { slips: 0.1 }], ['12 rounds', { slips: 0.2 }],
  ['picky user, fixed 12 rounds', { slips: 0.1, neitherBeyond: 0.5, rounds: 12 }],
  ['picky user, extra rounds', { slips: 0.1, neitherBeyond: 0.5 }],
  ['very picky user, fixed 12 rounds', { slips: 0.1, neitherBeyond: 0.25, rounds: 12 }],
  ['very picky user, extra rounds', { slips: 0.1, neitherBeyond: 0.25 }],
]) {
  const r = simulate({ users: 150, ...o });
  console.log(`| ${name} | ${o.slips * 100}% | ${pct(r.median)} | ${pct(r.worstQuarter)} | ${r.hueError.toFixed(0)} deg | ${r.neither.toFixed(1)} |`);
}
