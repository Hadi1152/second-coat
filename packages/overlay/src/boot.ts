/** Entry point of the script the proxy adds to the user's own site. */
import { rgbToOklch } from '@secondcoat/core';
import { createQueue, linkedPages, settled, visit, type Visit } from './pages.js';
import { mountPanel, stateOf, type Kept, type Panel } from './panel.js';
import { siteTarget, type SiteReport } from './site-target.js';

const KEY = 'secondcoat-work';
const PREFIX = '/__secondcoat/';
const me = document.currentScript as HTMLScriptElement | null;
const token = me?.dataset['token'] ?? '';
const reporting = me?.dataset['report'] !== undefined;
me?.remove(); // gone before a framework compares the page with its own copy

const read = (): Kept | null => {
  try { return JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as Kept | null; } catch { return null; }
};
/** It may come from another version of the tool. */
const valid = (k: Kept | null): k is Kept =>
  !!k && typeof k.own === 'object' && Array.isArray(k.shared) && typeof k.pages === 'object' && typeof k.decor === 'object';
const post = (path: string, body: unknown): Promise<Response> =>
  fetch(PREFIX + path, { method: 'POST', keepalive: path === 'work', headers: { 'content-type': 'application/json', 'x-secondcoat-token': token }, body: JSON.stringify(body) });

/** Main hues of a logo picture from the same site, strongest first. Empty when there is none. */
async function logoHues(): Promise<{ h: number; share: number }[]> {
  const img = document.querySelector<HTMLImageElement>(
    'img[class*=logo i],img[id*=logo i],img[alt*=logo i],img[src*=logo i],header a[href="/"] img,nav a[href="/"] img',
  );
  if (!img || !img.src) return [];
  try {
    await img.decode();
    const c = document.createElement('canvas');
    c.width = c.height = 96;
    const g = c.getContext('2d', { willReadFrequently: true })!;
    g.drawImage(img, 0, 0, 96, 96);
    const { data } = g.getImageData(0, 0, 96, 96); // throws for a picture from another site
    const bins = new Array<number>(36).fill(0);
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3]! < 128) continue;
      const { l, c: chroma, h } = rgbToOklch([data[i]! / 255, data[i + 1]! / 255, data[i + 2]! / 255]);
      if (chroma > 0.06 && l > 0.35) bins[Math.floor(h / 10) % 36]! += chroma;
    }
    const all = bins.reduce((a, b) => a + b, 0);
    if (all < 2) return [];
    // Peaks: each takes its neighbours with it, so one color is counted once.
    const out: { h: number; share: number }[] = [];
    const left = [...bins];
    while (out.length < 5) {
      const i = left.indexOf(Math.max(...left));
      const near = [-2, -1, 0, 1, 2].map((d) => (i + d + 36) % 36);
      const sum = near.reduce((a, k) => a + left[k]!, 0);
      if (sum / all < 0.01) break;
      out.push({ h: i * 10 + 5, share: sum / all });
      for (const k of near) left[k] = 0;
    }
    return out;
  } catch { return []; }
}

async function start(): Promise<void> {
  // This tab knows best. Otherwise what was kept with the project, by an earlier run perhaps.
  const [kept, logo] = await Promise.all([read() ?? fetch(PREFIX + 'work', { headers: { 'x-secondcoat-token': token } }).then((r) => (r.ok ? (r.json() as Promise<Kept | null>) : null)).catch(() => null), logoHues()]);
  let panel: Panel | null = null;
  const target = siteTarget({ onRefresh: () => panel?.refresh() });
  let timer = 0;
  let waiting: (() => void) | null = null;
  let latest: Kept | null = null;
  addEventListener('pagehide', () => waiting?.()); // a click on a link must not lose the last change
  panel = mountPanel({
    target, logo, kept: valid(kept) ? kept : null,
    onKeep: (k) => {
      latest = k;
      try { sessionStorage.setItem(KEY, JSON.stringify(k)); } catch { /* the copy with the project is enough */ }
      clearTimeout(timer);
      const send = (): void => { waiting = null; void post('work', k).catch(() => {}); };
      waiting = send;
      timer = window.setTimeout(send, 300);
    },
    onSave: async (base, t, watch) => {
      const reports = [target.report(base)];
      const missed: string[] = [];
      const work = structuredClone(latest);
      const queue = createQueue(location.pathname, work ? [...Object.keys(work.pages), ...Object.keys(work.own)] : []);
      queue.add(linkedPages());
      const one = async (): Promise<void> => {
        for (let path = work && !watch.enough() ? queue.next() : null; path; path = watch.enough() ? null : queue.next()) {
          const got = await visit(path, work, token, PREFIX + 'overlay.js');
          if (!got) { missed.push(path); continue; }
          queue.add(got.links);
          if (got.report.page !== path && queue.seen(got.report.page)) continue;
          reports.push(got.report);
          watch.count(reports.length);
        }
      };
      await Promise.all([one(), one()]); // two at a time, which a dev server can take
      const res = await post('save', { pages: reports });
      if (!res.ok) throw new Error(String(res.status));
      const { dir, files } = (await res.json()) as { dir: string; files: string[] };
      return { files, next: t.savedNext, text: t.prompt(dir, files.some((f) => f.includes('/pages/'))), pages: reports.length, missed, left: queue.left };
    },
  });
}

/** In a hidden frame of our own: color this page like the open one, say what changed, and that is all. */
async function reportOnly(): Promise<void> {
  const { __secondcoat: kept } = window as unknown as { __secondcoat?: Kept };
  let answer: Visit | null = null;
  try {
    await settled();
    if (valid(kept ?? null)) {
      const target = siteTarget();
      const s = stateOf(kept!, location.pathname, target.original, target.decor);
      target.loadEdits(s.edits);
      target.setDecor(s.decor);
      target.apply(s.base);
      const report: SiteReport = target.report(s.base);
      target.stop();
      answer = { report, links: linkedPages() };
    }
  } catch { /* the page that asked counts this one as missed */ }
  parent.postMessage({ secondcoat: token, visit: answer }, location.origin);
}

if (reporting) void reportOnly();
else if (window.top === window) {
  const go = (): void => void setTimeout(() => void start(), 250); // let the framework finish first
  if (document.readyState === 'complete') go();
  else addEventListener('load', go, { once: true });
}
