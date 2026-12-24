/** Starting someone's project for them: its own dev script, or a plain server for plain files. */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import type http from 'node:http';
import { join } from 'node:path';
import { answers, listening, USUAL } from './sites.js';
import { serveFolder } from './static.js';
import { StartError } from './words.js';

export type Plan =
  | { kind: 'script'; dir: string; command: string; /** False when its packages were never installed. */ ready: boolean; install: string }
  | { kind: 'files'; dir: string; root: string };

export interface Running {
  url: URL;
  stop(): void;
  /** Called when it stops by itself. */
  onExit(call: () => void): void;
}

const SCRIPTS = ['dev', 'start', 'serve', 'develop'];
const ROOTS = ['.', 'public', 'dist', 'build', 'out', 'www', 'site', 'docs', 'src'];

function runner(dir: string, declared: unknown): string {
  const name = typeof declared === 'string' ? declared.split('@')[0]! : '';
  if (['npm', 'pnpm', 'yarn', 'bun'].includes(name)) return name;
  const has = (f: string): boolean => existsSync(join(dir, f));
  return has('pnpm-lock.yaml') ? 'pnpm' : has('yarn.lock') ? 'yarn' : has('bun.lock') || has('bun.lockb') ? 'bun' : 'npm';
}

/** How this folder can be shown in a browser. Null when we do not know. */
export function planFor(dir: string): Plan | null {
  try {
    const pack = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as {
      scripts?: Record<string, unknown>; packageManager?: unknown; dependencies?: object; devDependencies?: object;
    };
    const script = SCRIPTS.find((s) => typeof pack.scripts?.[s] === 'string');
    if (script) {
      const by = runner(dir, pack.packageManager);
      const needs = Object.keys({ ...pack.dependencies, ...pack.devDependencies }).length > 0;
      const ready = !needs || existsSync(join(dir, 'node_modules')) || existsSync(join(dir, '.pnp.cjs')) || existsSync(join(dir, '../../node_modules'));
      return { kind: 'script', dir, command: `${by} run ${script}`, ready, install: `${by} install` };
    }
  } catch { /* no package.json, or a broken one */ }
  const root = ROOTS.map((r) => join(dir, r)).find((r) => statSync(join(r, 'index.html'), { throwIfNoEntry: false })?.isFile());
  return root ? { kind: 'files', dir, root } : null;
}

// eslint-disable-next-line no-control-regex
const clean = (s: string): string => s.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '');
/** The address a dev server prints: "Local: http://localhost:5173/". */
export function addressIn(output: string): URL | null {
  const hit = /https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\])(?::\d+)?/i.exec(clean(output));
  if (!hit) return null;
  const url = new URL(hit[0]);
  url.hostname = 'localhost'; // 0.0.0.0 is where it listens, not where to visit
  return url;
}

function killTree(child: ChildProcess): void {
  if (child.exitCode !== null || !child.pid) return;
  if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
  else try { process.kill(-child.pid, 'SIGTERM'); } catch { child.kill(); }
}

export async function startProject(plan: Plan, say: (text: string) => void = () => {}, wait = 120_000): Promise<Running> {
  if (plan.kind === 'files') {
    const server: http.Server = serveFolder(plan.root);
    const port = await listenFrom(server, 4100);
    return { url: new URL(`http://localhost:${port}`), stop: () => { server.closeAllConnections(); server.close(); }, onExit: () => {} };
  }
  if (!plan.ready) throw new StartError('not-installed', plan.install);

  const before = new Set<number>();
  await Promise.all(USUAL.map(async (p) => { if (await listening(new URL(`http://localhost:${p}`))) before.add(p); }));
  const env: NodeJS.ProcessEnv = { ...process.env, BROWSER: 'none' }; // we open the page, not the dev server
  delete env['ELECTRON_RUN_AS_NODE'];
  const child = spawn(plan.command, { cwd: plan.dir, shell: true, env, detached: process.platform !== 'win32', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  const kill = (): void => killTree(child);
  process.once('exit', kill); // never leave it running behind our back
  let output = '';
  const hear = (d: Buffer): void => {
    const t = d.toString('utf8');
    output = (output + t).slice(-20_000);
    say(t);
  };
  child.stdout.on('data', hear);
  child.stderr.on('data', hear);
  let over = false;
  const ends: (() => void)[] = [];
  child.on('error', () => { over = true; });
  child.on('exit', () => { over = true; process.off('exit', kill); ends.forEach((f) => f()); });

  const until = Date.now() + wait;
  while (Date.now() < until && !over) {
    const told = addressIn(output);
    if (told && (await listening(told))) return { url: told, stop: kill, onExit: (f) => void ends.push(f) };
    // Some servers say nothing. Look for a page that was not there before.
    if (!told) {
      for (const p of USUAL) {
        const url = new URL(`http://localhost:${p}`);
        if (!before.has(p) && (await listening(url)) && (await answers(url)) !== null) return { url, stop: kill, onExit: (f) => void ends.push(f) };
      }
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  kill();
  const last = clean(output).trim().split('\n').slice(-6).join('\n');
  throw new StartError(over ? 'stopped' : 'slow', `\n\n${plan.command}\n${last}`);
}

/** Listen on this port, or on the next free one. Only this computer can connect. */
export function listenFrom(server: http.Server, port: number, tries = 20): Promise<number> {
  return new Promise((done, stop) => {
    const failed = (e: NodeJS.ErrnoException): void => {
      if (e.code === 'EADDRINUSE' && tries > 0) done(listenFrom(server, port + 1, tries - 1));
      else stop(e);
    };
    server.once('error', failed);
    server.listen(port, '127.0.0.1', () => { server.off('error', failed); done(port); });
  });
}
