/** The start page: your projects, one click each. No terminal, no folder to drag. */
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import { chooseFolder } from './folder.js';
import { HOME_PAGE } from './home-page.js';
import { planFor, type Running } from './project.js';
import { localName } from './proxy.js';
import { openTool, siteOf, type Tool } from './run.js';
import { belongs, findSites } from './sites.js';
import { explain, StartError } from './words.js';
import { dataFolder } from './work.js';

export const listFile = (): string => join(dataFolder(), 'projects.json');

export function readProjects(): string[] {
  try {
    const list: unknown = JSON.parse(readFileSync(listFile(), 'utf8'));
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string').slice(0, 30) : [];
  } catch { return []; }
}
export function rememberProject(dir: string, keep = true): void {
  const list = readProjects().filter((d) => resolve(d) !== resolve(dir));
  if (keep) list.unshift(resolve(dir));
  mkdirSync(dirname(listFile()), { recursive: true });
  writeFileSync(listFile(), JSON.stringify(list, null, 2) + '\n', 'utf8');
}

const isFolder = (dir: string): boolean => isAbsolute(dir) && !!statSync(dir, { throwIfNoEntry: false })?.isDirectory();

export interface Home { server: http.Server; stop(): void }

export function createHome(options: { onQuit?: () => void; choose?: typeof chooseFolder } = {}): Home {
  const token = randomBytes(24).toString('hex');
  const open = new Map<string, { tool: Tool; started: Running | null }>();
  const busy = new Map<string, Promise<string>>();

  const close = (dir: string): void => {
    const it = open.get(dir);
    open.delete(dir);
    it?.tool.stop();
    it?.started?.stop();
  };
  const launch = async (dir: string): Promise<string> => {
    const old = open.get(dir);
    if (old) return old.tool.address;
    const { url, started } = await siteOf(dir);
    try {
      const tool = await openTool({ target: url, project: dir });
      open.set(dir, { tool, started });
      started?.onExit(() => close(dir));
      return tool.address;
    } catch (e) { started?.stop(); throw e; }
  };

  const act = async (path: string, dir: string): Promise<unknown> => {
    switch (path) {
      case 'state': {
        const projects = readProjects();
        const sites = await findSites();
        return {
          projects: projects.map((d) => ({
            dir: d, name: basename(d), there: existsSync(d), saved: existsSync(join(d, '.secondcoat', 'tokens.css')),
            open: open.has(d), running: sites.find((s) => belongs(s.folder, d))?.url.origin ?? null,
          })),
          // Running now, from a folder that is not on the list yet.
          found: sites.filter((s) => s.folder && planFor(s.folder) && !projects.some((d) => belongs(s.folder, d)))
            .map((s) => ({ dir: s.folder, name: s.title || basename(s.folder!), running: s.url.origin })),
        };
      }
      case 'choose': {
        const picked = await (options.choose ?? chooseFolder)();
        return picked && isFolder(picked) ? act('add', picked) : { dir: null };
      }
      case 'add':
        if (!isFolder(dir)) throw new StartError('no-folder');
        if (!planFor(dir)) throw new StartError('no-page');
        rememberProject(dir);
        return { dir: resolve(dir) };
      case 'open': {
        // Only folders the person added, or whose site is running now.
        if (!isFolder(dir)) throw new StartError('no-folder');
        if (!readProjects().some((d) => d === dir) && !(await findSites()).some((s) => s.folder === dir)) throw new StartError('no-folder');
        if (!readProjects().includes(dir)) rememberProject(dir);
        if (!busy.has(dir)) busy.set(dir, launch(dir).finally(() => busy.delete(dir)));
        return { address: await busy.get(dir) };
      }
      case 'stop': close(dir); return {};
      case 'forget': close(dir); rememberProject(dir, false); return {};
      case 'quit': setTimeout(() => options.onQuit?.(), 100); return {};
      default: return null;
    }
  };

  const server = http.createServer((req, res) => {
    void (async () => {
      const send = (code: number, body: string, type = 'application/json; charset=utf-8'): void => {
        res.writeHead(code, {
          'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer',
        }).end(body);
      };
      if (!localName(req.headers.host)) return send(403, '{}');
      if (req.method === 'GET' && req.url === '/') return send(200, HOME_PAGE.replace('__TOKEN__', token), 'text/html; charset=utf-8');
      // It starts programs, so nobody but this page may ask: same origin, and the token of this run.
      if (req.method !== 'POST' || req.headers.origin !== `http://${req.headers.host}` || req.headers['x-secondcoat-token'] !== token) return send(req.method === 'POST' ? 403 : 404, '{}');
      let text = '';
      for await (const part of req) { text += String(part); if (text.length > 10_000) return send(413, '{}'); }
      let lang: 'en' | 'ar' = 'en';
      try {
        const { dir = '', lang: l } = JSON.parse(text || '{}') as { dir?: unknown; lang?: unknown };
        if (l === 'ar') lang = 'ar';
        const out = await act((req.url ?? '').slice(1), typeof dir === 'string' ? dir : '');
        send(out ? 200 : 404, JSON.stringify(out ?? {}));
      } catch (e) { send(400, JSON.stringify({ error: explain(e, lang) })); }
    })().catch(() => res.destroy());
  });
  return { server, stop: () => { for (const dir of [...open.keys()]) close(dir); server.closeAllConnections(); server.close(); } };
}
