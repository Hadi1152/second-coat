import { statSync } from 'node:fs';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { parseArgs } from 'node:util';
import { createHome } from './home.js';
import { listenFrom, planFor, startProject } from './project.js';
import { openTool, sitesFor } from './run.js';
import { isLocal, listening, openBrowser } from './sites.js';

/** Filled in by the build. */
declare const __VERSION__: string;

const HELP = `Second Coat: recolor your running site by hand, on the real page.

  secondcoat [address] [options]     in your project's folder
  secondcoat home                    a page with all your projects, one click each

  address           Your running site, for example http://localhost:3000.
                    Left out, the site of this folder is found, or started for you.

  --dir <folder>    Your project. The result goes in <folder>/.secondcoat (default: this folder)
  --port <number>   Port to show your site on (default: 4012)
  --no-open         Do not open the browser
  --allow-remote    Accept an address that is not on this computer
  --version, --help
`;

const fail = (message: string): never => {
  console.error(message);
  process.exit(1);
};

/** What has to stop with us: a project we started, the start page. */
const ends: (() => void)[] = [];
let ending = false;
function end(code = 0): void {
  if (ending) return;
  ending = true;
  for (const stop of ends) try { stop(); } catch { /* the others still have to stop */ }
  process.exit(code);
}
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(signal, () => end());

async function home(port: number, open: boolean): Promise<void> {
  const it = createHome({ onQuit: () => end() });
  ends.push(() => it.stop());
  const address = `http://localhost:${await listenFrom(it.server, port)}`;
  console.log(`\nSecond Coat is open in your browser: ${address}\nKeep this window open while you work. Close it to stop.`);
  if (open) openBrowser(address);
}

/** Which page to show when no address was given. */
async function pick(project: string): Promise<URL | null> {
  const { mine, unknown } = await sitesFor(project);
  if (mine[0]) { console.log(`Found your site at ${mine[0].url.origin}`); return mine[0].url; }
  const plan = planFor(project);
  const how = plan && (plan.kind === 'script' ? plan.command : 'open the files of this folder');
  if (unknown.length === 1 && !plan) { console.log(`Found a site at ${unknown[0]!.url.origin}`); return unknown[0]!.url; }
  if (unknown.length && process.stdin.isTTY) {
    if (how) console.log(`  1  Start this project (${how})`);
    unknown.forEach((s, i) => console.log(`  ${i + (how ? 2 : 1)}  ${s.url.origin}  ${s.title}`));
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    const n = Math.max(1, Number(await rl.question('Which one? [1] ')) || 1) - (how ? 2 : 1);
    rl.close();
    if (n >= 0) return (unknown[n] ?? unknown[0]!).url;
  }
  if (!plan) return null;
  console.log(plan.kind === 'script' ? `Starting your project: ${plan.command}` : `Showing the files in ${plan.root}`);
  const started = await startProject(plan, (t) => process.stdout.write(t));
  ends.push(() => started.stop());
  started.onExit(() => { if (!ending) { console.error('\nYour project stopped.'); end(1); } });
  return started.url;
}

async function main(): Promise<void> {
  let parsed;
  try {
    parsed = parseArgs({
      allowPositionals: true, allowNegative: true,
      options: {
        dir: { type: 'string', default: '.' }, port: { type: 'string' }, open: { type: 'boolean', default: true },
        'allow-remote': { type: 'boolean', default: false }, help: { type: 'boolean', short: 'h' }, version: { type: 'boolean', short: 'v' },
      },
    });
  } catch (e) { return fail(`${(e as Error).message}\n\n${HELP}`); }
  const { values, positionals } = parsed;
  if (values.help) return console.log(HELP);
  if (values.version) return console.log(__VERSION__);
  if (positionals[0] === 'check') return fail('"check" is not built yet.');

  const wanted = Number(values.port ?? (positionals[0] === 'home' ? 4010 : 4012));
  if (!Number.isInteger(wanted) || wanted < 1 || wanted > 65535) fail('--port must be a number between 1 and 65535.');
  if (positionals[0] === 'home') return home(wanted, values.open);
  const project = resolve(values.dir);
  if (!statSync(project, { throwIfNoEntry: false })?.isDirectory()) fail(`No such folder: ${project}`);

  let target: URL;
  if (positionals[0]) {
    const text = /^\d+$/.test(positionals[0]) ? `http://localhost:${positionals[0]}` : /^https?:/i.test(positionals[0]) ? positionals[0] : `http://${positionals[0]}`;
    if (!URL.canParse(text)) return fail(`Not an address: ${positionals[0]}`);
    target = new URL(text);
    if (!isLocal(target.hostname)) {
      if (!values['allow-remote']) return fail(`${target.hostname} is not on this computer.\nAdd --allow-remote if you really mean it.`);
      console.log('Note: this site is not on this computer. Its pages pass through here without their security policy (CSP).');
    } else if (target.protocol === 'http:' && !(await listening(target))) {
      return fail(`Nothing answers at ${target.origin}.\nStart your site first, or leave the address out and it is started for you.`);
    }
  } else {
    const found = await pick(project);
    if (!found) return fail(`No page found in ${project}.\nRun this in the folder of your project, give an address (secondcoat http://localhost:3000), or use: secondcoat home`);
    target = found;
  }

  const tool = await openTool({ target, project, port: wanted, onSave: (s) => console.log(`Saved ${s.files.join(' and ')} in ${project}`) });
  ends.push(() => tool.stop());
  console.log(`\nReady: ${tool.address}\nYour files are not touched. The result goes in ${resolve(project, '.secondcoat')}\nPress Ctrl+C to stop.`);
  if (values.open) openBrowser(tool.address);
}

// The project's own output is on screen already, so its last lines are not repeated.
main().catch((e: unknown) => { console.error(`\n${e instanceof Error ? e.message.split('\n\n')[0] : String(e)}`); end(1); });
