import { mkdtemp, mkdir, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import http, { type RequestOptions, type Server } from 'node:http';
import net, { type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { literalsFile, readReport, saveReport, tokensFile } from '../src/export.js';
import { createProxy, inject } from '../src/proxy.js';

const open: Server[] = [];
const listen = (s: Server): Promise<number> =>
  new Promise((ok) => s.listen(0, '127.0.0.1', () => { open.push(s); ok((s.address() as AddressInfo).port); }));
interface Reply { status: number; headers: http.IncomingHttpHeaders; body: string }
const ask = (port: number, path: string, o: RequestOptions = {}, body?: string): Promise<Reply> => new Promise((ok, no) => {
  const r = http.request({ host: '127.0.0.1', port, path, ...o, headers: { host: `localhost:${port}`, ...(o.headers as object) } }, (res) => {
    let t = '';
    res.setEncoding('utf8').on('data', (d: string) => { t += d; }).on('end', () => ok({ status: res.statusCode!, headers: res.headers, body: t }));
  });
  r.on('error', no);
  r.end(body);
});

const report = {
  page: '/', mode: 'light', roles: [{ role: 'accent', from: '#4f46e5', to: 'oklch(0.5 0.1 160)' }],
  variables: [{ name: '--brand', selector: ':root', conditions: ['@layer theme'], from: '#4f46e5', to: '#2f6f4e' }],
  literals: [
    { from: '#4F46E5', to: '#2f6f4e', kind: 'bg', places: ['/style.css .btn { background-color }'] },
    { from: '#abcdef', to: '#123456', kind: 'text', places: ['/style.css .x { color }'] },
  ],
  rules: [
    { selector: '.btn', conditions: [], prop: 'background-color', value: '#2f6f4e', important: false },
    { selector: '.btn', conditions: [], prop: 'color', value: '#ffffff', important: false },
    { selector: '.a', conditions: ['@media (min-width: 40em)', '@layer utilities'], prop: 'color', value: '#111111', important: true },
  ],
  keyframes: ['@keyframes pulse { \n  0% { color: red; }\n  100% { color: blue; }\n}'],
  overrides: [{ selector: 'button.btn', prop: 'color', value: '#111111', why: 'readable' }],
  kept: ['#dc2626'], blockedSheets: 1, decor: {},
};

let site: number;
let proxy: number;
let seen: http.IncomingMessage;
let saved: unknown;
beforeAll(async () => {
  const upstream = http.createServer((req, res) => {
    seen = req;
    const here = `http://localhost:${site}`;
    if (req.url === '/away') { res.writeHead(302, { location: `${here}/login?x=1` }).end(); return; }
    if (req.url === '/abroad') { res.writeHead(302, { location: 'https://example.com/' }).end(); return; }
    if (req.url === '/zip') { res.writeHead(200, { 'content-type': 'text/html', 'content-encoding': 'gzip', etag: 'x' }).end(gzipSync('<body>hi</body>')); return; }
    if (req.url === '/data') { res.writeHead(200, { 'content-type': 'application/json' }).end('{"a":"</body>"}'); return; }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': "default-src 'none'" });
    res.end(`<html><body><script>"</body>"</script><p>مرحبا é</p><a href="${here}/x">x</a></body></html>`);
  });
  upstream.on('upgrade', (req, socket) => {
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nupgrade: websocket\r\nconnection: Upgrade\r\nx-origin: ${req.headers.origin}\r\nx-host: ${req.headers.host}\r\n\r\n`);
    socket.on('data', (d) => socket.write(`echo:${d}`));
  });
  site = await listen(upstream);
  proxy = await listen(createProxy({
    target: new URL(`http://localhost:${site}`), overlay: 'OVERLAY', token: 'tok',
    save: async (r) => { saved = r; return { dir: '.secondcoat/', files: [] }; },
  }));
});
afterAll(() => open.forEach((s) => { s.closeAllConnections(); s.close(); }));

describe('proxy', () => {
  it('adds the script to pages, before the real end of the body, and drops CSP', async () => {
    const r = await ask(proxy, '/');
    expect(r.body).toContain('<p>مرحبا é</p>');
    expect(r.body).toMatch(/<script src="\/__secondcoat\/overlay\.js" data-token="tok"><\/script><\/body><\/html>$/);
    expect(r.body.match(/overlay\.js/g)).toHaveLength(1);
    expect(r.body).toContain(`href="http://localhost:${proxy}/x"`);
    expect(r.headers['content-security-policy']).toBeUndefined();
    expect(Number(r.headers['content-length'])).toBe(Buffer.byteLength(r.body));
    expect(inject(Buffer.from('<meta http-equiv="Content-Security-Policy" content="x"><p>a'), '!').toString()).toBe('<p>a!');
  });
  it('leaves everything else alone', async () => {
    expect((await ask(proxy, '/data')).body).toBe('{"a":"</body>"}');
  });
  it('handles a server that compresses anyway', async () => {
    const r = await ask(proxy, '/zip');
    expect(r.body).toContain('hi<script');
    expect(r.headers['content-encoding']).toBeUndefined();
    expect(r.headers.etag).toBeUndefined();
  });
  it('keeps redirects inside, and lets others out', async () => {
    expect((await ask(proxy, '/away')).headers.location).toBe(`http://localhost:${proxy}/login?x=1`);
    expect((await ask(proxy, '/abroad')).headers.location).toBe('https://example.com/');
  });
  it('looks like a direct visit to the site', async () => {
    await ask(proxy, '/', { headers: { origin: `http://localhost:${proxy}` } });
    expect(seen.headers.host).toBe(`localhost:${site}`);
    expect(seen.headers.origin).toBe(`http://localhost:${site}`);
  });
  it('passes WebSockets through', async () => {
    const text = await new Promise<string>((ok, no) => {
      let t = '';
      const s = net.connect(proxy, '127.0.0.1', () =>
        s.write(`GET /hmr HTTP/1.1\r\nHost: localhost:${proxy}\r\nOrigin: http://localhost:${proxy}\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n`));
      s.on('error', no);
      s.on('data', (d) => {
        t += d;
        if (t.includes('\r\n\r\n') && !t.includes('echo')) s.write('ping');
        if (t.includes('echo:ping')) { s.destroy(); ok(t); }
      });
    });
    expect(text).toContain(`x-origin: http://localhost:${site}`);
    expect(text).toContain(`x-host: localhost:${site}`);
  });
  it('says so when the site is down', async () => {
    const p = await listen(createProxy({ target: new URL('http://localhost:1'), overlay: '', token: '', save: async () => ({ dir: '', files: [] }) }));
    const r = await ask(p, '/');
    expect([r.status, r.body]).toEqual([502, expect.stringContaining('not answering')]);
  });
});

describe('who may save', () => {
  const post = (headers: object, body = '{}') => ask(proxy, '/__secondcoat/save', { method: 'POST', headers: headers as http.OutgoingHttpHeaders }, body);
  it('only our own page with the token of this run', async () => {
    const origin = `http://localhost:${proxy}`;
    expect((await post({ origin: 'https://evil.example', 'x-secondcoat-token': 'tok' })).status).toBe(403);
    expect((await post({ 'x-secondcoat-token': 'tok' })).status).toBe(403);
    expect((await post({ origin })).status).toBe(403);
    expect((await post({ origin, 'x-secondcoat-token': 'no' })).status).toBe(403);
    expect(saved).toBeUndefined();
    expect((await post({ origin, 'x-secondcoat-token': 'tok' }, 'oops')).status).toBe(400);
    expect((await post({ origin, 'x-secondcoat-token': 'tok' }, '{"a":1}')).status).toBe(200);
    expect(saved).toEqual({ a: 1 });
    expect((await ask(proxy, '/__secondcoat/save')).status).toBe(405);
  });
  it('another name pointed at this computer gets nothing', async () => {
    expect((await ask(proxy, '/', { headers: { host: 'evil.example' } })).status).toBe(403);
    expect((await ask(proxy, '/__secondcoat/overlay.js', { headers: { host: `evil.example:${proxy}` } })).status).toBe(403);
  });
});

describe('files', () => {
  let dir: string;
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'secondcoat-cli-'));
    await mkdir(join(dir, 'src'));
    await mkdir(join(dir, 'node_modules'));
    await writeFile(join(dir, 'src/app.css'), 'body{}\n.btn { background: #4f46e5 }\n.c { color: rgb(79, 70, 229) }\n');
    await writeFile(join(dir, 'src/App.tsx'), 'const x = <b style={{ color: "#4F46E5" }} />;\n'.replace('"#4F46E5"', '`#4F46E5`'));
    await writeFile(join(dir, 'node_modules/x.css'), 'a{color:#4f46e5}');
  });
  afterAll(() => rm(dir, { recursive: true, force: true }));

  it('writes two files, with the exact place of each color', async () => {
    const r = await saveReport(report, dir);
    expect(r.files).toEqual(['.secondcoat/tokens.css', '.secondcoat/literals.md']);
    const md = await readFile(join(dir, '.secondcoat/literals.md'), 'utf8');
    expect(md).toContain('| src/app.css:2 | `#4f46e5` | `#2f6f4e` | bg |');
    expect(md).toContain('| src/app.css:3 | `rgb(79, 70, 229)` | `#2f6f4e` | bg |');
    expect(md).toContain('| src/App.tsx:1 |');
    expect(md).not.toContain('node_modules');
    expect(md).toContain('## Not found in the source');
    expect(md).toContain('1 style sheet(s)');
    expect(await readdir(join(dir, '.secondcoat'))).toEqual(['literals.md', 'tokens.css']);
    expect(await readFile(join(dir, 'src/app.css'), 'utf8')).toContain('#4f46e5'); // the source is untouched
  });
  it('the style file reads well', () => {
    const css = tokensFile(readReport(report));
    expect(css).toContain('@layer theme {\n  :root {\n    --brand: #2f6f4e;\n  }\n}');
    expect(css).toContain('.btn {\n  background-color: #2f6f4e;\n  color: #ffffff;\n}');
    expect(css).toContain('@media (min-width: 40em) {\n  @layer utilities {\n    .a {\n      color: #111111 !important;');
    expect(css).toContain('@keyframes pulse');
    expect(css.split('{').length).toBe(css.split('}').length);
    expect(literalsFile({ ...readReport(report), literals: [], kept: [] }, new Map())).toContain('Every color on the page comes from a variable');
  });
  it('refuses a report that tries to write something else', async () => {
    const bad = (change: object): Promise<unknown> => saveReport({ ...report, ...change }, dir);
    await expect(bad({ variables: [{ ...report.variables[0], to: 'red } body { display: none' }] })).rejects.toThrow('Bad report');
    await expect(bad({ rules: [{ ...report.rules[0], selector: 'a{}</style><script>' }] })).rejects.toThrow('Bad report');
    await expect(bad({ keyframes: ['@keyframes a { 0% { b { c: d } } }'] })).rejects.toThrow('Bad report');
    await expect(bad({ kept: 'x' })).rejects.toThrow('Bad report');
    await expect(saveReport(null, dir)).rejects.toThrow('Bad report');
  });
  it('does not follow a .secondcoat link out of the project', async () => {
    const other = await mkdtemp(join(tmpdir(), 'secondcoat-link-'));
    await symlink(tmpdir(), join(other, '.secondcoat'));
    await expect(saveReport(report, other)).rejects.toThrow('outside');
    await rm(other, { recursive: true });
  });
});
