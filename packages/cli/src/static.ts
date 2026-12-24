/** Shows a folder of plain files, for sites that need no build. Reads only, and only for this computer. */
import { createReadStream } from 'node:fs';
import { readFile, realpath, stat } from 'node:fs/promises';
import http from 'node:http';
import { extname, join, sep } from 'node:path';
import { localName } from './proxy.js';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.gif': 'image/gif', '.webp': 'image/webp', '.avif': 'image/avif', '.ico': 'image/x-icon', '.woff': 'font/woff', '.woff2': 'font/woff2',
  '.ttf': 'font/ttf', '.otf': 'font/otf', '.mp4': 'video/mp4', '.webm': 'video/webm', '.mp3': 'audio/mpeg', '.pdf': 'application/pdf',
  '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml; charset=utf-8', '.wasm': 'application/wasm',
};

export function serveFolder(folder: string): http.Server {
  const root = realpath(folder);
  /** The file for an address, or null. Never outside the folder, never a hidden file such as .env. */
  const find = async (path: string): Promise<string | null> => {
    const base = await root;
    const parts = path.split('/').filter(Boolean);
    if (parts.some((p) => p.startsWith('.') || /[\\:\0]/.test(p) || p === 'node_modules')) return null;
    const at = join(base, ...parts);
    for (const file of [at, join(at, 'index.html'), at + '.html']) {
      try {
        const real = await realpath(file);
        if (!real.startsWith(base + sep) || real.slice(base.length).split(sep).some((p) => p.startsWith('.'))) continue;
        if ((await stat(real)).isFile()) return real;
      } catch { /* try the next one */ }
    }
    return null;
  };

  return http.createServer((req, res) => {
    void (async () => {
      if (!localName(req.headers.host)) { res.writeHead(403).end(); return; }
      if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405).end(); return; }
      const [raw = '/', query] = (req.url ?? '/').split('?');
      let path: string;
      try { path = decodeURIComponent(raw); } catch { res.writeHead(400).end(); return; }
      const file = await find(path);
      if (!file) {
        const page = await find('/404.html');
        res.writeHead(404, { 'content-type': TYPES['.html'] }).end(page ? await readFile(page) : 'Not found');
        return;
      }
      // A folder without its slash would break every relative link on the page.
      if (file.endsWith(sep + 'index.html') && !path.endsWith('/') && !path.endsWith('.html')) {
        res.writeHead(302, { location: raw.replace(/^\/+/, '/') + '/' + (query ? `?${query}` : '') }).end();
        return;
      }
      const size = (await stat(file)).size;
      const head = { 'content-type': TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream', 'cache-control': 'no-store' };
      if (req.method === 'HEAD') { res.writeHead(200, { ...head, 'content-length': size }).end(); return; }
      // Videos ask for one part at a time.
      const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '');
      if (range && Number(range[1]) < size) {
        const from = Number(range[1]);
        const to = Math.min(range[2] ? Number(range[2]) : size - 1, size - 1);
        res.writeHead(206, { ...head, 'content-length': to - from + 1, 'content-range': `bytes ${from}-${to}/${size}` });
        createReadStream(file, { start: from, end: to }).on('error', () => res.destroy()).pipe(res);
        return;
      }
      res.writeHead(200, { ...head, 'content-length': size });
      createReadStream(file).on('error', () => res.destroy()).pipe(res);
    })().catch(() => { if (!res.headersSent) res.writeHead(500); res.end(); });
  });
}
