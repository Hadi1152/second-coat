import http, { type IncomingHttpHeaders, type IncomingMessage, type OutgoingHttpHeaders, type ServerResponse } from 'node:http';
import https from 'node:https';
import net from 'node:net';
import tls from 'node:tls';
import { brotliDecompressSync, gunzipSync, inflateSync } from 'node:zlib';

export interface ProxyOptions {
  target: URL;
  /** Text of the script added to every page. */
  overlay: string;
  /** Random per run. Without it, any site open in the browser could write to this computer. */
  token: string;
  save(report: unknown): Promise<{ dir: string; files: string[] }>;
  /** Unsaved work, kept between runs. */
  work?: { read(): Promise<unknown>; write(work: unknown): Promise<void> };
}

const PREFIX = '/__secondcoat/';
const MAX_SAVE = 40_000_000; // many pages at once
const HOP = new Set(['connection', 'keep-alive', 'proxy-connection', 'transfer-encoding', 'upgrade', 'te', 'trailer']);

const html = (title: string, body: string): string =>
  `<!doctype html><meta charset=utf-8><title>${title}</title><body style="font:17px/1.6 system-ui;max-width:36em;margin:12vh auto;padding:0 16px"><h1 style="font-size:24px">${title}</h1><p>${body}`;

/** Put the script before the last </body>, and take out a CSP that would stop it. */
export function inject(page: Buffer, tag: string, from?: string, to?: string): Buffer {
  // latin1 keeps every byte as it is, whatever the real encoding of the page is.
  let text = page.toString('latin1');
  text = text.replace(/<meta\b[^>]*http-equiv\s*=\s*["']?content-security-policy[^>]*>/gi, '');
  if (from && to) text = text.replaceAll(from, to);
  const at = text.toLowerCase().lastIndexOf('</body>');
  text = at < 0 ? text + tag : text.slice(0, at) + tag + text.slice(at);
  return Buffer.from(text, 'latin1');
}

const unpack = (body: Buffer, encoding: string | undefined): Buffer | null => {
  switch ((encoding ?? 'identity').trim().toLowerCase()) {
    case '': case 'identity': return body;
    case 'gzip': case 'x-gzip': return gunzipSync(body);
    case 'br': return brotliDecompressSync(body);
    case 'deflate': return inflateSync(body);
    default: return null;
  }
};

export const localName = (host: string | undefined): boolean => /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(host ?? '');

/** Shows the user's own site on another port, with our script added. Only for this computer. */
export function createProxy(options: ProxyOptions): http.Server {
  const { target, token } = options;
  const secure = target.protocol === 'https:';
  const port = Number(target.port || (secure ? 443 : 80));
  const host = target.hostname.replace(/^\[|\]$/g, '');
  const tag = `<script src="${PREFIX}overlay.js" data-token="${token}"></script>`;

  const forward = (h: IncomingHttpHeaders, here: string): OutgoingHttpHeaders => {
    const out: OutgoingHttpHeaders = {};
    for (const [k, v] of Object.entries(h)) if (!HOP.has(k) && v !== undefined) out[k] = v;
    out['host'] = target.host;
    // Dev servers compare these with their own address.
    for (const k of ['origin', 'referer']) {
      const v = out[k];
      if (typeof v === 'string' && v.startsWith(here)) out[k] = target.origin + v.slice(here.length);
    }
    return out;
  };

  const own = async (req: IncomingMessage, res: ServerResponse, here: string): Promise<void> => {
    const answer = (code: number, body: string, type = 'text/plain; charset=utf-8'): void => {
      res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
      res.end(body);
    };
    const path = (req.url ?? '').split('?')[0]!.slice(PREFIX.length);
    if (path === 'overlay.js' && req.method === 'GET') return answer(200, options.overlay, 'text/javascript; charset=utf-8');
    if (path !== 'save' && path !== 'work') return answer(404, 'Not found');
    if (path === 'work' && req.method === 'GET') {
      // Same-origin requests of this kind carry no origin. The token is what counts.
      if (req.headers['x-secondcoat-token'] !== token) return answer(403, 'Wrong token');
      return answer(200, JSON.stringify((await options.work?.read()) ?? null), 'application/json');
    }
    if (req.method !== 'POST') return answer(405, 'POST only');
    if (req.headers.origin !== here) return answer(403, 'Wrong origin');
    if (req.headers['x-secondcoat-token'] !== token) return answer(403, 'Wrong token');
    const parts: Buffer[] = [];
    let size = 0;
    for await (const part of req) {
      size += (part as Buffer).length;
      if (size > MAX_SAVE) return answer(413, 'Too large');
      parts.push(part as Buffer);
    }
    let report: unknown;
    try { report = JSON.parse(Buffer.concat(parts).toString('utf8')); } catch { return answer(400, 'Not JSON'); }
    if (path === 'work') { await options.work?.write(report); return answer(200, '{}', 'application/json'); }
    try { answer(200, JSON.stringify(await options.save(report)), 'application/json'); }
    catch (e) { answer(400, e instanceof Error ? e.message : 'Could not save'); }
  };

  const server = http.createServer((req, res) => {
    // A page elsewhere can point its own domain name at 127.0.0.1. Only our own names get in.
    if (!localName(req.headers.host)) { res.writeHead(403).end('Open this through localhost.'); return; }
    const here = `http://${req.headers.host}`;
    if (req.url?.startsWith(PREFIX)) { void own(req, res, here).catch(() => res.destroy()); return; }

    const headers = forward(req.headers, here);
    headers['accept-encoding'] = 'identity';
    const wantsPage = req.headers['sec-fetch-dest'] === 'document' || (req.headers.accept ?? '').includes('text/html');
    if (wantsPage) { delete headers['if-none-match']; delete headers['if-modified-since']; }

    const up = (secure ? https : http).request(
      { host, port, method: req.method, path: req.url, headers, ...(secure ? { rejectUnauthorized: false, servername: host } : {}) },
      (reply) => {
        const out: OutgoingHttpHeaders = {};
        for (const [k, v] of Object.entries(reply.headers)) if (!HOP.has(k) && v !== undefined) out[k] = v;
        delete out['content-security-policy'];
        delete out['content-security-policy-report-only'];
        delete out['x-frame-options']; // the other pages are read in a frame
        const to = reply.headers.location;
        if (to) {
          const twins = [target.origin, target.origin.replace('//localhost', '//127.0.0.1'), target.origin.replace('//127.0.0.1', '//localhost')];
          const hit = twins.find((o) => to === o || to.startsWith(o + '/') || to.startsWith(o + '?'));
          if (hit) out['location'] = here + to.slice(hit.length);
        }
        const isPage = /^text\/html/i.test(reply.headers['content-type'] ?? '') && req.method !== 'HEAD' && req.headers['sec-fetch-dest'] !== 'iframe';
        if (!isPage) {
          res.writeHead(reply.statusCode ?? 502, reply.statusMessage, out);
          reply.pipe(res);
          return;
        }
        const parts: Buffer[] = [];
        reply.on('data', (d: Buffer) => parts.push(d));
        reply.on('error', () => res.destroy());
        reply.on('end', () => {
          const raw = Buffer.concat(parts);
          let body: Buffer | null = null;
          try { body = unpack(raw, reply.headers['content-encoding']); } catch { /* pass it on as it came */ }
          if (body && raw.length > 0) {
            body = inject(body, tag, target.origin, here);
            delete out['content-encoding'];
            delete out['etag'];
            delete out['last-modified'];
            out['cache-control'] = 'no-store';
          }
          out['content-length'] = (body ?? raw).length;
          res.writeHead(reply.statusCode ?? 502, reply.statusMessage, out);
          res.end(body ?? raw);
        });
      },
    );
    up.on('error', () => {
      if (res.headersSent) { res.destroy(); return; }
      res.writeHead(502, { 'content-type': 'text/html; charset=utf-8' });
      res.end(html('Your site is not answering', `Nothing is running at ${target.origin}. Start it, then reload this page.`));
    });
    res.on('close', () => up.destroy());
    req.pipe(up);
  });

  // WebSockets go straight through, so hot reload keeps working.
  server.on('upgrade', (req, socket, head) => {
    if (!localName(req.headers.host)) { socket.destroy(); return; }
    const here = `http://${req.headers.host}`;
    const lines = [`${req.method} ${req.url} HTTP/1.1`];
    for (let i = 0; i < req.rawHeaders.length; i += 2) {
      const name = req.rawHeaders[i]!;
      let value = req.rawHeaders[i + 1]!;
      if (/^host$/i.test(name)) value = target.host;
      if (/^origin$/i.test(name) && value === here) value = target.origin;
      lines.push(`${name}: ${value}`);
    }
    const up = secure ? tls.connect({ host, port, rejectUnauthorized: false, servername: host }) : net.connect({ host, port });
    const stop = (): void => { up.destroy(); socket.destroy(); };
    up.once(secure ? 'secureConnect' : 'connect', () => {
      up.write(lines.join('\r\n') + '\r\n\r\n');
      if (head.length) up.write(head);
      up.pipe(socket).pipe(up);
    });
    up.on('error', stop);
    socket.on('error', stop);
    up.on('close', stop);
    socket.on('close', stop);
  });
  return server;
}
