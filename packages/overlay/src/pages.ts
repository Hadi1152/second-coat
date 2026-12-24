/** The other pages of the site, looked at out of sight, so that one save covers all of them. */
import type { SiteReport } from './site-target.js';

/** Opening these could do something: sign out, delete, pay, download. */
const RISKY = /(log|sign)[-_]?(out|off)|delete|remove|destroy|unsubscribe|checkout|download|\/api\//i;
const PAGE = /(^|\/)([^./]*|[^/]*\.(html?|php|aspx?|jsp))$/i;
export const MOST = 24;
/** Of /blog/1, /blog/2, /blog/3... a few are enough: they share their styles. */
const ALIKE = 3;

/** Paths this page links to that are safe to open. */
export function linkedPages(doc: Document = document): string[] {
  const out = new Set<string>();
  for (const a of doc.querySelectorAll<HTMLAnchorElement>('a[href]')) {
    if (a.closest('[data-secondcoat]') || a.hasAttribute('download') || a.origin !== location.origin) continue;
    if (/^(#|javascript:)/i.test(a.getAttribute('href')!) || !PAGE.test(a.pathname) || RISKY.test(a.href)) continue;
    out.add(a.pathname);
  }
  return [...out];
}

/** /about, /about/ and /about/index.html are one page. */
export const samePage = (path: string): string => path.replace(/(^|\/)index\.html?$/i, '$1').replace(/(.)\/+$/, '$1');

/** Which paths to open, in order. Decides as links are found. */
export function createQueue(start: string, sure: readonly string[]): { add(paths: readonly string[], sure?: boolean): void; next(): string | null; seen(path: string): boolean; readonly left: number } {
  const known = new Set([samePage(start)]);
  const folders = new Map<string, number>();
  const line: string[] = [];
  let opened = 0;
  let over = 0;
  const it = {
    add(paths: readonly string[], certain = false): void {
      for (const p of paths) {
        const key = samePage(p);
        if (known.has(key)) continue;
        known.add(key);
        const folder = key.slice(0, key.lastIndexOf('/'));
        const n = (folders.get(folder) ?? 0) + 1;
        folders.set(folder, n);
        if (!certain && folder && n > ALIKE) continue;
        line.push(p);
      }
    },
    next(): string | null {
      if (opened >= MOST) { over += line.length; line.length = 0; return null; }
      const p = line.shift() ?? null;
      if (p) opened++;
      return p;
    },
    /** A redirect can end on a page that was looked at already. */
    seen(path: string): boolean { const key = samePage(path); if (known.has(key)) return true; known.add(key); return false; },
    get left() { return over; },
  };
  it.add(sure, true);
  return it;
}

export interface Visit { report: SiteReport; links: string[] }

/** Open a page in a frame nobody sees, let our script color it there, and take its report. Null when it does not work. */
export function visit(path: string, work: unknown, token: string, script: string, patience = 20_000): Promise<Visit | null> {
  return new Promise((done) => {
    const frame = document.createElement('iframe');
    frame.setAttribute('data-secondcoat', '');
    frame.setAttribute('aria-hidden', 'true');
    frame.tabIndex = -1;
    // As large as the window: media queries must answer as they do here.
    frame.style.cssText = 'position:fixed;top:0;left:-300vw;width:100vw;height:100vh;border:0;pointer-events:none';
    const end = (result: Visit | null): void => {
      clearTimeout(timer);
      removeEventListener('message', hear);
      frame.remove();
      done(result);
    };
    const hear = (e: MessageEvent): void => {
      if (e.source !== frame.contentWindow || e.origin !== location.origin) return;
      const data = e.data as { secondcoat?: string; visit?: Visit | null };
      if (data?.secondcoat === token) end(data.visit ?? null);
    };
    const timer = window.setTimeout(() => end(null), patience);
    addEventListener('message', hear);
    frame.addEventListener('load', () => {
      try {
        const doc = frame.contentDocument;
        if (!doc || doc.contentType !== 'text/html' || frame.contentWindow!.location.origin !== location.origin) return end(null);
        if (doc.URL === 'about:blank') return;
        const [nav] = frame.contentWindow!.performance.getEntriesByType('navigation') as (PerformanceNavigationTiming & { responseStatus?: number })[];
        if ((nav?.responseStatus ?? 200) >= 400) return end(null); // an error page is not one of theirs
        (frame.contentWindow as unknown as { __secondcoat?: unknown }).__secondcoat = work;
        const s = doc.createElement('script');
        s.src = script;
        s.dataset['token'] = token;
        s.dataset['report'] = '';
        s.onerror = () => end(null);
        doc.body.append(s);
      } catch { end(null); }
    });
    frame.src = path;
    document.documentElement.append(frame);
  });
}

/** Until the page has been still for a moment: frameworks and data arrive after the load event. */
export function settled(still = 350, most = 4000): Promise<void> {
  return new Promise((done) => {
    let timer = 0;
    const end = (): void => { watch.disconnect(); clearTimeout(timer); clearTimeout(last); done(); };
    const again = (): void => { clearTimeout(timer); timer = window.setTimeout(end, still); };
    const watch = new MutationObserver(again);
    const last = window.setTimeout(end, most);
    watch.observe(document.documentElement, { childList: true, subtree: true });
    again();
  });
}
