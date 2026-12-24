import { tokensCss } from '@secondcoat/core';
import { mountPanel, varsTarget, type Kept, type Panel } from '@secondcoat/overlay';
import { makeSite, SITES, type Site } from './sites.js';

const pick = document.getElementById('pick')!;
const stage = document.getElementById('stage')!;
let panel: Panel | null = null;

const load = (key: string): string | null => { try { return localStorage.getItem(key); } catch { return null; } };
const store = (key: string, value: string): void => { try { localStorage.setItem(key, value); } catch { /* lasts as long as the page */ } };

function show(site: Site): void {
  panel?.remove();
  const el = makeSite(site);
  stage.replaceChildren(el);
  scrollTo(0, 0);
  pick.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset['site'] === site.id)));
  store('secondcoat-demo-site', site.id);
  const target = varsTarget(el, { original: site.original, mode: site.mode, decor: site.decor });
  const key = 'secondcoat-demo-' + site.id;
  let kept: Kept | null = null;
  try { kept = JSON.parse(load(key) ?? 'null') as Kept | null; } catch { /* start fresh */ }
  panel = mountPanel({
    target, lang: 'ar', kept,
    onKeep: (k) => store(key, JSON.stringify(k)),
    // Nothing to save into here: the result is there to copy.
    onSave: (base, t) => Promise.resolve({ files: [], next: t.demoNext, text: tokensCss(target.effective(base)) }),
  });
}
for (const site of SITES) {
  const b = document.createElement('button');
  b.textContent = site.name;
  b.title = site.about;
  b.dataset['site'] = site.id;
  b.onclick = () => show(site);
  pick.append(b);
}
const last = load('secondcoat-demo-site');
show(SITES.find((s) => s.id === last) ?? SITES[1]!);
