import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import http, { type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHome, readProjects } from '../src/home.js';
import { addressIn, planFor, startProject } from '../src/project.js';
import { belongs, folderInCommand, listening } from '../src/sites.js';
import { serveFolder } from '../src/static.js';
import { explain, StartError } from '../src/words.js';

let dir: string;
const open: Server[] = [];
const listen = (s: Server): Promise<number> =>
  new Promise((ok) => s.listen(0, '127.0.0.1', () => { open.push(s); ok((s.address() as AddressInfo).port); }));
interface Reply { status: number; headers: http.IncomingHttpHeaders; body: string }
const ask = (port: number, path: string, o: http.RequestOptions = {}, body?: string): Promise<Reply> => new Promise((ok, no) => {
  const r = http.request({ host: '127.0.0.1', port, path, ...o, headers: { host: `localhost:${port}`, ...(o.headers as object) } }, (res) => {
    let t = '';
    res.setEncoding('utf8').on('data', (d: string) => { t += d; }).on('end', () => ok({ status: res.statusCode!, headers: res.headers, body: t }));
  });
  r.on('error', no);
  r.end(body);
});
const put = async (path: string, text: string): Promise<void> => { await mkdir(join(dir, path, '..'), { recursive: true }); await writeFile(join(dir, path), text); };

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'second coat start-')); // with a space, like most Windows folders
  process.env['SECONDCOAT_HOME'] = join(dir, 'home');
  await put('plain/index.html', '<title>Plain</title><body>hello</body>');
  await put('plain/about/index.html', 'about');
  await put('plain/contact.html', 'contact');
  await put('plain/404.html', 'my own 404');
  await put('plain/.env', 'SECRET=1');
  await put('outside.txt', 'private');
  await symlink(join(dir, 'outside.txt'), join(dir, 'plain/link.txt'));
  await put('deep/public/index.html', 'x');
  await put('empty/readme.txt', 'x');
  await put('app/package.json', JSON.stringify({ scripts: { start: 'node server.js', dev: 'node server.js' } }));
  await put('app/server.js', "const s=require('http').createServer((q,r)=>{r.setHeader('content-type','text/html');r.end('<title>App</title><body>app</body>')});s.listen(0,'127.0.0.1',()=>console.log('  \\x1b[32mLocal\\x1b[0m:   \\x1b[36mhttp://localhost:\\x1b[1m'+s.address().port+'\\x1b[22m/\\x1b[39m'))");
  await put('broken/package.json', JSON.stringify({ scripts: { dev: 'node -e "console.error(\'port is on fire\');process.exit(3)"' } }));
  await put('fresh/package.json', JSON.stringify({ scripts: { dev: 'vite' }, devDependencies: { vite: '1' } }));
  await put('fresh/pnpm-lock.yaml', '');
});
afterAll(async () => { for (const s of open) { s.closeAllConnections(); s.close(); } await rm(dir, { recursive: true, force: true }); });

describe('which way to start a folder', () => {
  it('its own script first, plain files second, otherwise nothing', () => {
    expect(planFor(join(dir, 'app'))).toMatchObject({ kind: 'script', command: 'npm run dev', ready: true });
    expect(planFor(join(dir, 'fresh'))).toMatchObject({ command: 'pnpm run dev', ready: false, install: 'pnpm install' });
    expect(planFor(join(dir, 'plain'))).toMatchObject({ kind: 'files', root: join(dir, 'plain') });
    expect(planFor(join(dir, 'deep'))).toMatchObject({ kind: 'files', root: join(dir, 'deep/public') });
    expect(planFor(join(dir, 'empty'))).toBeNull();
    expect(planFor(join(dir, 'nowhere'))).toBeNull();
  });

  it('reads the address dev servers print', () => {
    expect(addressIn('\x1b[32m➜\x1b[39m  \x1b[1mLocal\x1b[22m:   \x1b[36mhttp://localhost:\x1b[1m5173\x1b[22m/\x1b[39m')?.origin).toBe('http://localhost:5173');
    expect(addressIn('   - Local:        http://localhost:3000')?.origin).toBe('http://localhost:3000');
    expect(addressIn('Listening on http://0.0.0.0:8000')?.origin).toBe('http://localhost:8000');
    expect(addressIn('[wrangler:info] Ready on http://127.0.0.1:8788')?.origin).toBe('http://localhost:8788');
    expect(addressIn('see https://vite.dev/guide')).toBeNull();
  });

  it('knows a project from the command line of its server', () => {
    expect(folderInCommand('"C:\\Program Files\\nodejs\\node.exe" "C:\\Users\\Me\\my shop\\node_modules\\vite\\bin\\vite.js"')).toBe('C:\\Users\\Me\\my shop');
    expect(folderInCommand('node C:\\work\\shop\\node_modules\\next\\dist\\bin\\next dev')).toBe('C:\\work\\shop');
    expect(folderInCommand('python -m http.server')).toBeNull();
    expect(belongs('/a/shop', '/a/shop')).toBe(true);
    expect(belongs('/a/shop/web', '/a/shop')).toBe(true);
    expect(belongs('/a/shop2', '/a/shop')).toBe(false);
    expect(belongs(null, '/a/shop')).toBe(false);
  });
});

describe('starting', () => {
  it('a project with a script, and all of it stops', async () => {
    const it = await startProject(planFor(join(dir, 'app'))!);
    expect((await fetch(it.url)).status).toBe(200);
    it.stop();
    for (let i = 0; i < 40 && (await listening(it.url)); i++) await new Promise((r) => setTimeout(r, 100));
    expect(await listening(it.url)).toBe(false);
  });
  it('says what went wrong, with the last words of the project', async () => {
    const e = await startProject(planFor(join(dir, 'broken'))!).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(StartError);
    expect(explain(e, 'en')).toContain('port is on fire');
    expect(explain(e, 'ar')).toMatch(/توقّف.*[\s\S]*port is on fire/);
    expect(explain(await startProject(planFor(join(dir, 'fresh'))!).catch((x: unknown) => x), 'en')).toContain('pnpm install');
  });
});

describe('plain files', () => {
  let port: number;
  beforeAll(async () => { port = await listen(serveFolder(join(dir, 'plain'))); });

  it('pages, folders, clean addresses, and the own 404', async () => {
    expect(await ask(port, '/')).toMatchObject({ status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } });
    expect((await ask(port, '/about?x=1')).headers.location).toBe('/about/?x=1');
    expect((await ask(port, '/about/')).body).toBe('about');
    expect((await ask(port, '/contact')).body).toBe('contact');
    expect(await ask(port, '/nope')).toMatchObject({ status: 404, body: 'my own 404' });
    expect(await ask(port, '/contact.html', { headers: { range: 'bytes=1-3' } })).toMatchObject({ status: 206, body: 'ont' });
  });
  it('nothing hidden, nothing outside, nobody else', async () => {
    for (const path of ['/.env', '/%2e%65nv', '/../outside.txt', '/..%2foutside.txt', '/%2e%2e/outside.txt', '/link.txt', '/..%5coutside.txt', '/%00']) {
      const r = await ask(port, path);
      expect([400, 404], path).toContain(r.status);
      expect(r.body).not.toMatch(/SECRET|private/);
    }
    expect((await ask(port, '/', { headers: { host: 'evil.example' } })).status).toBe(403);
    expect((await ask(port, '/', { method: 'POST' })).status).toBe(405);
  });
});

describe('the start page', () => {
  let port: number;
  let token: string;
  let home: ReturnType<typeof createHome>;
  const say = async (path: string, body: object = {}, headers: object = {}): Promise<Reply> =>
    ask(port, path, { method: 'POST', headers: { origin: `http://localhost:${port}`, 'x-secondcoat-token': token, ...headers } }, JSON.stringify(body));
  beforeAll(async () => {
    home = createHome({ choose: () => Promise.resolve(join(dir, 'plain')) });
    port = await listen(home.server);
    token = /const token='(\w+)'/.exec((await ask(port, '/')).body)![1]!;
  });
  afterAll(() => home.stop());

  it('only its own page can ask for anything', async () => {
    expect((await say('/state', {}, { 'x-secondcoat-token': 'x' })).status).toBe(403);
    expect((await say('/state', {}, { origin: 'http://evil.example' })).status).toBe(403);
    expect((await say('/state', {}, { host: 'evil.example' })).status).toBe(403);
    expect((await ask(port, '/state')).status).toBe(404);
  });
  it('adds a project, opens it once, forgets it', async () => {
    expect((await say('/add', { dir: join(dir, 'empty'), lang: 'ar' })).body).toContain('index.html');
    expect((await say('/add', { dir: 'relative' })).status).toBe(400);
    expect((await say('/open', { dir: join(dir, 'app') })).status).toBe(400); // never added
    expect(JSON.parse((await say('/choose')).body)).toEqual({ dir: join(dir, 'plain') });
    expect(readProjects()).toEqual([join(dir, 'plain')]);
    const [a, b] = await Promise.all([say('/open', { dir: join(dir, 'plain') }), say('/open', { dir: join(dir, 'plain') })]);
    expect(a.body).toBe(b.body);
    const { address } = JSON.parse(a.body) as { address: string };
    expect(await (await fetch(address)).text()).toContain('/__secondcoat/overlay.js');
    expect(JSON.parse((await say('/state')).body).projects).toMatchObject([{ name: 'plain', open: true, there: true, saved: false }]);
    await say('/forget', { dir: join(dir, 'plain') });
    expect(readProjects()).toEqual([]);
    await expect(fetch(address)).rejects.toThrow();
  });
});
