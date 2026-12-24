/** Finding web pages that are already running on this computer. */
import { execFile, spawn } from 'node:child_process';
import http from 'node:http';
import net from 'node:net';
import { resolve } from 'node:path';

/** Where dev servers usually live: Next, Vite, Angular, Astro, Django, Live Server... */
export const USUAL = [3000, 5173, 3001, 5174, 4173, 4200, 4321, 8080, 8000, 8788, 5000, 5500, 8888, 4000, 1313, 9000];

export interface Site {
  url: URL;
  title: string;
  /** The project folder it runs from, when that can be told. */
  folder: string | null;
}

export const isLocal = (host: string): boolean =>
  host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host.endsWith('.localhost');

/** Is anything listening? Asked before the page itself, because a first build can take a while. */
export function listening(url: URL): Promise<boolean> {
  return new Promise((done) => {
    const s = net.connect({ host: url.hostname.replace(/^\[|\]$/g, ''), port: Number(url.port || 80) });
    const end = (yes: boolean): void => { s.destroy(); done(yes); };
    s.setTimeout(2000, () => end(false));
    s.on('connect', () => end(true)).on('error', () => end(false));
  });
}

/** The title of the page, or null when it is not a web page. */
export function answers(url: URL): Promise<string | null> {
  return new Promise((done) => {
    const req = http.get(url, { headers: { accept: 'text/html' }, timeout: 15_000 }, (res) => {
      let body = '';
      const code = res.statusCode ?? 0;
      const page = /text\/html/.test(res.headers['content-type'] ?? '') || (code >= 300 && code < 400);
      res.setEncoding('utf8');
      res.on('data', (d: string) => { if (body.length < 20_000) body += d; });
      res.on('end', () => done(page ? (/<title[^>]*>([^<]*)/i.exec(body)?.[1]?.trim() ?? '') : null));
      res.on('error', () => done(null));
    });
    // Listening but slow: a dev server still building. Count it.
    req.on('timeout', () => { done(''); req.destroy(); });
    req.on('error', () => done(null));
  });
}

/** Everything that runs on the usual ports. */
export async function findSites(skip: readonly number[] = []): Promise<Site[]> {
  const tries = USUAL.filter((p) => !skip.includes(p)).map(async (p): Promise<Site | null> => {
    const url = new URL(`http://localhost:${p}`);
    const title = (await listening(url)) ? await answers(url) : null;
    return title === null ? null : { url, title, folder: await folderOf(p) };
  });
  return (await Promise.all(tries)).filter((x) => x !== null);
}

const run = (file: string, args: string[]): Promise<string> =>
  new Promise((done) => execFile(file, args, { timeout: 8000, windowsHide: true, encoding: 'utf8' }, (_e, out) => done(out ?? '')));

/** The project in a command line: node "C:\work\shop\node_modules\vite\bin\vite.js" runs C:\work\shop. */
export function folderInCommand(command: string): string | null {
  const hit = /(?:^|["'\s=])((?:[A-Za-z]:[\\/]|\/)[^"']*?)[\\/]node_modules[\\/]/.exec(command);
  return hit ? hit[1]! : null;
}

const known = new Map<string, string | null>();
/** Asking Windows starts PowerShell, so one answer is good for a while. */
const asked = new Map<number, { at: number; folder: Promise<string | null> }>();

/** Which folder the program on this port was started in. Asks the system once per program. */
export async function folderOf(port: number): Promise<string | null> {
  if (process.platform === 'win32') {
    const script = `Get-NetTCPConnection -State Listen -LocalPort ${port} -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique | ForEach-Object { (Get-CimInstance Win32_Process -Filter "ProcessId=$_").CommandLine }`;
    const old = asked.get(port);
    if (old && Date.now() - old.at < 60_000) return old.folder;
    const folder = run('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(`[Console]::OutputEncoding=[Text.Encoding]::UTF8; $ProgressPreference='SilentlyContinue'; ${script}`, 'utf16le').toString('base64')]).then(folderInCommand);
    asked.set(port, { at: Date.now(), folder });
    return folder;
  }
  const pid = /^p(\d+)$/m.exec(await run('lsof', ['-nP', `-iTCP:${port}`, '-sTCP:LISTEN', '-Fp']))?.[1];
  if (!pid) return null;
  if (!known.has(pid)) {
    const cwd = /^n(\/.*)$/m.exec(await run('lsof', ['-a', '-p', pid, '-d', 'cwd', '-Fn']))?.[1];
    known.set(pid, cwd && cwd !== '/' ? cwd : null);
  }
  return known.get(pid)!;
}

const plain = (dir: string): string => {
  const p = resolve(dir).replace(/[\\/]+$/, '');
  return process.platform === 'win32' ? p.toLowerCase() : p;
};
/** Is this the same project, or one part of it? */
export function belongs(folder: string | null, project: string): boolean {
  if (!folder) return false;
  const [a, b] = [plain(folder), plain(project)];
  return a === b || a.startsWith(b + (process.platform === 'win32' ? '\\' : '/'));
}

export function openBrowser(url: string): void {
  const [cmd, args] =
    process.platform === 'win32' ? ['cmd', ['/c', 'start', '""', url.replace(/&/g, '^&')]]
    : process.platform === 'darwin' ? ['open', [url]]
    : ['xdg-open', [url]];
  spawn(cmd as string, args as string[], {
    stdio: 'ignore', detached: true, windowsVerbatimArguments: true, windowsHide: true,
  }).on('error', () => {}).unref();
}
