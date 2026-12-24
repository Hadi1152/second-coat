/** The whole tool in one panel: no steps, no questions. Everything shows on the page at once. */
import {
  contrast, createLearner, ensureContrast, fitPalette, follow, fromHex, hasSecond, ideas, parseColor, readableOn, readTune, refit, strongest, suggest,
  toGamut, toHex, tune,
  type Axis, type FollowKey, type Learner, type Oklch, type PageFacts, type Palette, type Role, type SlotKind,
} from '@secondcoat/core';
import { ar } from './i18n/ar.js';
import { en, type Strings } from './i18n/en.js';
import { applyFixes, fixesFor, scan, type Fix, type Scan } from './hard.js';
import { samePage } from './pages.js';
import { PANEL_CSS } from './panel-css.js';
import { selectorFor, type Decor, type SavedEdits, type Slot, type Target } from './target.js';

export type Lang = 'en' | 'ar';
export const STRINGS: Record<Lang, Strings> = { en, ar };

type Hexes = Record<string, string>;
/** The color set by hand last, and what the rest of the page does about it. */
interface Lead { slot: string; hex: string; kind: SlotKind; role: Role | null; before: Hexes | null; key: FollowKey | null }
interface State { base: Palette | null; edits: SavedEdits; decor: Decor; lead: Lead | null }

/** Everything needed to go on later: after a reload, on another page, or tomorrow. */
export interface Kept {
  /** The own colors of each page at the time. When one changed since, its code did, and the rest is out of date. */
  own: Record<string, string>;
  base: Hexes | null;
  /** The own palette of the page `base` was made on. */
  made: Hexes;
  shared: SavedEdits['shared'];
  /** Changes to single elements belong to the page they were made on. */
  pages: Record<string, SavedEdits['local']>;
  decor: Decor;
  lead: Lead | null;
  open: boolean;
  freedom: number;
  lang: Lang;
}

/** Shown after saving: where it went, and a text to copy. */
export interface Saved {
  files: string[]; next: string; text: string;
  /** How many pages it covers, the ones that would not open, and how many were too many. */
  pages?: number; missed?: string[]; left?: number;
}
/** How far a save is, and whether the person has seen enough. */
export interface SaveWatch { count(pages: number): void; enough(): boolean }

export interface PanelOptions {
  target: Target & { readonly blockedSheets?: number };
  lang?: Lang;
  logo?: PageFacts['logo'];
  kept?: Kept | null;
  onKeep?: (kept: Kept) => void;
  onSave: (base: Palette | null, t: Strings, watch: SaveWatch) => Promise<Saved>;
}

export interface Panel {
  host: HTMLElement;
  /** The page changed under the tool: hot reload, or another view. */
  refresh(): void;
  toggle(open?: boolean): void;
  remove(): void;
}

const hexes = (p: Palette | null): Hexes | null => p && Object.fromEntries(Object.entries(p).map(([k, c]) => [k, toHex(c)]));
const palette = (h: Hexes | null): Palette | null => h && (Object.fromEntries(Object.entries(h).map(([k, v]) => [k, fromHex(v)])) as Palette);
const same = (a: Palette, b: Palette): boolean => (Object.keys(a) as (keyof Palette)[]).every((k) => toHex(a[k]) === toHex(b[k]));
const slotKey = (slot: Slot, wide: boolean): string => (wide && slot.id ? `id:${slot.id}` : `${slot.kind}:${selectorFor(slot.here)}`);

const ORDER: readonly FollowKey[] = ['family', 'pair', 'star', 'mono', 'keep', 'spark'];
/** Which hand-set colors a slider takes over. Otherwise it would move everything except them. */
const TAKES: Record<Axis, readonly Role[]> = {
  hue: ['accent', 'accent2'], power: ['accent', 'accent2'], second: ['accent2'],
  warmth: ['ground', 'surface', 'line', 'ink', 'muted'], depth: ['ground', 'surface', 'line'],
};
const EVERY: readonly Role[] = ['ground', 'surface', 'line', 'ink', 'muted', 'accent', 'accent2', 'accentInk'];

const svg = (d: string): string => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
const ICON = {
  undo: svg('M9 5 4 10l5 5M4 10h10a5 5 0 0 1 0 10h-3'), redo: svg('m15 5 5 5-5 5M20 10H10a5 5 0 0 0 0 10h3'),
  hide: svg('M6 6l12 12M18 6 6 18'), up: svg('M12 19V5M6 11l6-6 6 6'),
  eye: svg('M2 12s4-6.5 10-6.5S22 12 22 12s-4 6.5-10 6.5S2 12 2 12zM12 9.2a2.8 2.8 0 1 0 0 5.6 2.8 2.8 0 0 0 0-5.6z'),
};
/** The logo without its colors: nothing in the panel may compete with the page. */
const MARK = '<svg class="mark" viewBox="44 0 112 200" aria-hidden="true"><path d="M134.5 51.7A36.7 36.7 0 1 0 100 101"/><path d="M100 101A36.7 36.7 0 1 1 65.5 150.3"/></svg>';
const EDITABLE = 'input:not([type=range]),textarea,select,[contenteditable]:not([contenteditable=false])';
const PHONE = 640;

const markOf = (own: Palette): string => [own.accent, own.accent2, own.ground, own.ink].map(toHex).join(' ');
/** /cafe/ and /cafe/index.html are one page. The address it was first seen under is its name. */
const nameIn = (map: Record<string, unknown>, path: string): string =>
  path in map ? path : (Object.keys(map).find((k) => samePage(k) === samePage(path)) ?? path);

/** What a page should look like after everything done so far, here or on another page. */
export function stateOf(kept: Kept, path: string, own: Palette, decor: Decor): { base: Palette | null; edits: SavedEdits; decor: Decor; usable: boolean } {
  // Colors were put into the code since: what was kept starts from a page that is gone.
  if ((kept.own[nameIn(kept.own, path)] ?? markOf(own)) !== markOf(own)) return { base: null, edits: { shared: [], local: [] }, decor, usable: false };
  const brought = palette(kept.base);
  const made = palette(kept.made ?? null);
  return {
    base: brought && made && !same(made, own) ? refit(brought, made, own) : brought,
    edits: { shared: kept.shared, local: kept.pages[nameIn(kept.pages, path)] ?? [] }, decor: kept.decor, usable: true,
  };
}

export function mountPanel({ target, logo = [], kept = null, onKeep, onSave, lang: wanted }: PanelOptions): Panel {
  const own = target.original;
  const { mode } = target;
  const facts: PageFacts = { own, mode, logo };
  let lang: Lang = kept?.lang ?? wanted ?? (navigator.language.startsWith('ar') ? 'ar' : 'en');
  let t = STRINGS[lang];

  let path = kept ? nameIn(kept.own, location.pathname) : location.pathname;
  const was = kept && stateOf(kept, path, own, target.decor);
  const usable = was?.usable ?? false;
  const marks: Kept['own'] = { ...(usable ? kept!.own : {}), [path]: markOf(own) };
  const pages: Kept['pages'] = usable ? kept!.pages : {};
  let address = location.pathname;
  let state: State = was
    ? { base: was.base, edits: was.edits, decor: was.decor, lead: usable ? kept!.lead : null }
    : { base: null, edits: { shared: [], local: [] }, decor: target.decor, lead: null };
  let past: State[] = [];
  let future: State[] = [];
  let open = kept?.open ?? true;
  let freedom = kept?.freedom ?? 0.5;
  let batch = 0;
  let list: Palette[] = [];
  let picked: Element | null = null;
  let kind: SlotKind | null = null;
  /** Null: not decided yet. A section means itself, anything else means every place its color is used. */
  let scope: boolean | null = null;
  let more = false;
  let saved: Saved | null = null;
  let trouble = '';
  let busy = false;
  let covered = 0;
  let enough = false;
  let dragging = false;
  let place: { x: number; y: number } | null = null;
  /** Hard texts of the page as it is now. Looked for after drawing, so nothing waits for it. */
  let reading: { of: State; found: Scan } | null = null;
  let mending: { before: State; found: Scan; fixes: Fix[]; off: Set<number> } | null = null;
  let compare: { learner: Learner; pair: [Palette, Palette]; at: 0 | 1; before: State } | null = null;

  const paint = (): void => {
    target.loadEdits(state.edits);
    target.setDecor(state.decor);
    target.apply(state.base);
  };
  const store = (): void => {
    delete pages[nameIn(pages, path)];
    if (state.edits.local.length) pages[path] = state.edits.local;
    const s = compare ? compare.before : mending ? mending.before : state;
    onKeep?.({ own: marks, base: hexes(s.base), made: hexes(own)!, shared: s.edits.shared, pages, decor: s.decor, lead: s.lead, open, freedom, lang });
  };
  const remember = (): void => { past.push(state); if (past.length > 200) past.shift(); future = []; saved = null; trouble = ''; };
  const done = (): void => { store(); draw(); };
  const walk = (from: State[], to: State[]): void => {
    const s = from.pop();
    if (!s) return;
    to.push(state);
    state = s;
    paint();
    done();
  };
  /** The palette on screen, hand-set colors included. */
  const now = (): Palette => target.effective(state.base);
  const fresh = (): void => { list = ideas({ ...facts, around: now(), freedom, batch }); };
  const without = (roles: readonly Role[]): SavedEdits => ({
    ...state.edits, shared: state.edits.shared.filter(([id]) => { const r = target.roleOf(id); return !r || !roles.includes(r); }),
  });
  const touched = (): boolean =>
    state.base !== null || state.edits.shared.length > 0 || state.edits.local.length > 0 ||
    state.decor.gradients !== target.decor.gradients || state.decor.glow !== target.decor.glow;

  // ---- parts ------------------------------------------------------------------------------------
  const host = document.createElement('div');
  host.setAttribute('data-secondcoat', '');
  const shadow = host.attachShadow({ mode: 'open' });
  const style = document.createElement('style');
  style.textContent = PANEL_CSS;
  const box = document.createElement('div');
  box.className = 'panel';
  box.setAttribute('role', 'region');
  const tab = document.createElement('button');
  tab.className = 'tab';
  tab.type = 'button';
  const live = document.createElement('div');
  live.className = 'sr';
  live.setAttribute('role', 'status');
  shadow.append(style, box, tab, live);

  const el = (tag: string, cls = '', text = ''): HTMLElement => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text) e.textContent = text;
    return e;
  };
  const button = (label: string, key: string, act: () => void, cls = '', icon = ''): HTMLButtonElement => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = cls;
    b.dataset['key'] = key;
    if (icon) { b.innerHTML = icon; b.setAttribute('aria-label', label); b.title = label; } else b.textContent = label;
    b.onclick = act;
    return b;
  };
  /** A color button. */
  const swatch = (c: Oklch, key: string, act: () => void): HTMLButtonElement => {
    const b = button('', key, act);
    b.style.background = toHex(c);
    b.setAttribute('aria-label', toHex(c));
    b.title = toHex(c);
    return b;
  };
  const dots = (colors: Oklch[]): HTMLElement => {
    const d = el('span', 'dots');
    for (const c of colors) { const i = el('i'); i.style.background = toHex(c); d.append(i); }
    return d;
  };
  const choice = (items: [label: string, key: string, on: boolean, act: () => void][], cls = 'seg'): HTMLElement => {
    const row = el('div', cls);
    for (const [label, key, on, act] of items) {
      const b = button(label, key, act);
      b.setAttribute('aria-pressed', String(on));
      row.append(b);
    }
    return row;
  };

  /** One slider. `look` gives the real color for each position, so the track shows what you will get. */
  const slider = (o: {
    key: string; name: string; ends?: readonly string[]; min: number; max: number; value: number;
    look?: (v: number) => Oklch; free?: boolean; input: (v: number) => void;
  }): HTMLElement => {
    const wrap = el('label', 'sl');
    const head = el('span', 'sl-h');
    head.append(el('b', '', o.name));
    if (o.ends) head.append(el('small', '', o.ends.join(t.dir === 'rtl' ? ' ← ' : ' → ')));
    const r = document.createElement('input');
    r.type = 'range';
    r.min = String(o.min); r.max = String(o.max); r.step = String((o.max - o.min) / 200); r.value = String(o.value);
    r.dataset['key'] = o.key;
    r.setAttribute('aria-label', o.name);
    if (o.look) {
      const stops = Array.from({ length: 25 }, (_, i) => toHex(toGamut(o.look!(o.min + ((o.max - o.min) * i) / 24))));
      r.style.setProperty('--look', `linear-gradient(to ${t.dir === 'rtl' ? 'left' : 'right'},${stops.join(',')})`);
    }
    let frameId = 0;
    const run = (): void => { frameId = 0; o.input(Number(r.value)); };
    r.addEventListener('input', () => {
      if (!dragging) { dragging = true; if (!o.free) remember(); }
      frameId ||= requestAnimationFrame(run); // at most once per picture, however fast the hand is
    });
    r.addEventListener('change', () => {
      if (frameId) { cancelAnimationFrame(frameId); run(); }
      dragging = false;
      done();
    });
    wrap.append(head, r);
    return wrap;
  };

  // ---- the page as a whole ------------------------------------------------------------------------
  const pageView = (): HTMLElement[] => {
    const p = now(); // a whole drag starts from here, so going back and forth loses nothing
    const stand = readTune(p, own, mode);
    const at = (axis: Axis, v: number): Palette => tune(p, axis, v, own, mode);
    const axis = (key: Axis, name: string, ends: readonly string[] | undefined, min: number, max: number, look: (v: number) => Oklch): HTMLElement =>
      slider({
        key, name, ...(ends ? { ends } : {}), min, max, value: stand[key], look,
        input: (v) => {
          state = { ...state, base: at(key, v), edits: without(TAKES[key]), lead: null };
          target.loadEdits(state.edits);
          target.apply(state.base);
        },
      });

    const ready = el('section');
    ready.dataset['first'] = '';
    const head = el('div', 'h');
    head.append(el('h2', '', t.ideas), button(t.another, 'another', () => { batch++; fresh(); draw(); }, 'small'));
    const grid = el('div', 'ideas');
    const tiles = (): void => grid.replaceChildren(...list.map((q, i) => {
      const b = button('', 'idea-' + i, () => {
        remember();
        state = { ...state, base: q, edits: without(EVERY), lead: null };
        paint();
        done();
      }, 'idea');
      const mini = el('span');
      mini.style.background = toHex(q.ground);
      for (const [tag, c] of [['i', q.ink], ['i', q.muted], ['u', q.accent], ['u', q.accent2]] as const) {
        const e = el(tag);
        e.style.background = toHex(c);
        mini.append(e);
      }
      b.append(mini);
      b.setAttribute('aria-label', t.idea(i + 1));
      b.setAttribute('aria-pressed', String(state.base !== null && same(q, p)));
      return b;
    }));
    tiles();
    ready.append(head, grid, slider({
      key: 'freedom', name: t.freedom, ends: t.freedomEnds, min: 0, max: 1, value: freedom, free: true,
      input: (v) => { freedom = v; fresh(); tiles(); },
    }));

    const hand = el('section');
    hand.append(
      el('h2', '', t.byHand),
      axis('hue', t.hue, undefined, 0, 360, (v) => at('hue', v).accent),
      axis('power', t.power, t.powerEnds, 0, 1, (v) => at('power', v).accent),
      axis('warmth', t.warmth, t.warmthEnds, -1, 1, (v) => {
        // Stronger than on the page, or nobody could tell the two ends apart.
        const g = at('warmth', v).ground;
        return { ...g, c: g.c * 2.2, l: mode === 'dark' ? Math.max(g.l, 0.32) : Math.min(g.l, 0.93) };
      }),
    );
    if (more) {
      if (hasSecond(own)) hand.append(axis('second', t.second, undefined, 0, 360, (v) => at('second', v).accent2));
      hand.append(axis('depth', t.depth, t.depthEnds, -1, 1, (v) => at('depth', v).ground));
      const has = (['gradients', 'glow'] as const).filter((k) => target.decor[k]);
      if (has.length) {
        hand.append(choice(has.map((k) => [t[k], k, state.decor[k], () => {
          remember();
          state = { ...state, decor: { ...state.decor, [k]: !state.decor[k] } };
          paint();
          done();
        }])));
      }
      hand.append(button(t.compare, 'compare', startCompare, 'wide'));
    }
    const links = el('div', 'pair');
    const extra = button(more ? t.less : t.more, 'more', () => { more = !more; draw(); }, 'text');
    extra.setAttribute('aria-expanded', String(more));
    links.append(extra);
    if (more) links.append(button(t.otherLanguage, 'lang', () => { lang = lang === 'ar' ? 'en' : 'ar'; t = STRINGS[lang]; done(); }, 'text'));
    hand.append(links);

    const out = [ready, hand, el('p', 'tip', t.tip)];
    if (target.blockedSheets) out.push(el('p', 'tip', t.blocked(target.blockedSheets)));
    return out;
  };

  // ---- one thing on the page ------------------------------------------------------------------------
  const ways = (l: Lead): ReturnType<typeof follow> =>
    l.role === 'data' ? [] : follow({ own, mode, color: fromHex(l.hex), kind: l.kind, role: l.role });
  /** What is under the hand-set color when the page follows it this way. */
  const laid = (l: Lead): Lead & { base: Palette | null } => {
    const all = ways(l);
    // A color dragged from blue to gray has other ways to be followed. Same place in the list.
    const w = l.key && (all.find((x) => x.key === l.key) ?? all[ORDER.indexOf(l.key) % 3]);
    return { ...l, key: w ? w.key : null, base: w ? w.palette : palette(l.before) };
  };

  const pickView = (slots: Slot[]): HTMLElement[] => {
    const slot = slots.find((s) => s.kind === kind) ?? slots[0]!;
    kind = slot.kind;
    const section = slot.kind === 'background' && slot.here !== slot.owner;
    const wide = slot.id !== null && (scope ?? !section);
    const color: Oklch = { ...slot.color, alpha: 1 };
    const key = slotKey(slot, wide);
    const mine = state.lead?.slot === key ? state.lead : null;

    const change = (c: Oklch): void => {
      const lead = laid({
        slot: key, hex: toHex(c), kind: slot.kind, role: wide ? slot.role : null,
        before: mine ? mine.before : hexes(state.base), key: mine?.key ?? null,
      });
      target.edit(slot, c, wide);
      const { base, ...rest } = lead;
      if (rest.key) target.apply(base);
      state = { ...state, base: rest.key ? base : state.base, edits: target.saveEdits(), lead: rest };
      hexIn.value = rest.hex;
      chip.style.background = rest.hex;
    };
    const once = (c: Oklch): void => { remember(); change({ ...c, alpha: 1 }); done(); };

    const top = el('section');
    if (slots.length > 1) top.append(choice(slots.map((s) => [t[s.kind], 'slot-' + s.kind, s === slot, () => { kind = s.kind; scope = null; draw(); }])));
    if (slot.id !== null && (slot.count > 1 || section)) {
      top.append(choice([
        [section ? t.wholePage : t.all(slot.count), 'all', wide, () => { scope = true; draw(); }],
        [section ? t.thisSection : t.one, 'one', !wide, () => { scope = false; draw(); }],
      ]));
    }
    const power = color.c / Math.max(0.001, strongest(color.l, color.h));
    const part = (k: string, name: string, max: number, value: number, make: (v: number) => Oklch, ends?: readonly string[]): HTMLElement =>
      slider({ key: k, name, ...(ends ? { ends } : {}), min: 0, max, value, look: make, input: (v) => change(toGamut(make(v))) });
    top.append(
      part('p-hue', t.hue, 360, color.h, (h) => {
        // Almost black or almost white shows no hue at all. Move just far enough to see one.
        if (color.l < 0.35) return { l: 0.42, c: 0.7 * strongest(0.42, h), h };
        if (color.l > 0.93) return { l: 0.93, c: Math.min(0.045, strongest(0.93, h)), h };
        return { l: color.l, c: Math.max(power, color.c < 0.02 ? 0.5 : 0) * strongest(color.l, h), h };
      }),
      part('p-power', t.power, 1, power, (v) => ({ l: color.l, c: v * strongest(color.l, color.h), h: color.h }), t.powerEnds),
      part('p-light', t.light, 1, color.l, (l) => ({ l, c: Math.min(color.c, strongest(l, color.h)), h: color.h }), t.lightEnds),
    );
    const row = el('div', 'hexrow');
    const chip = el('i', 'chip');
    chip.style.background = toHex(color);
    const hexIn = document.createElement('input');
    Object.assign(hexIn, { className: 'hex', value: toHex(color), spellcheck: false, maxLength: 9 });
    hexIn.dataset['key'] = 'hex';
    hexIn.setAttribute('aria-label', t.hex);
    hexIn.onchange = () => {
      const v = hexIn.value.trim();
      const c = parseColor(v.startsWith('#') ? v : '#' + v);
      hexIn.setAttribute('aria-invalid', String(!c));
      if (c && toHex(c) !== toHex(color)) once(c);
    };
    row.append(chip, hexIn);
    const Dropper = (window as unknown as { EyeDropper?: new () => { open(): Promise<{ sRGBHex: string }> } }).EyeDropper;
    if (Dropper && matchMedia('(hover:hover)').matches) {
      const drop = button(t.dropper, 'dropper', () => {
        new Dropper().open().then(({ sRGBHex }) => { const c = parseColor(sRGBHex); if (c) once(c); }, (e: Error) => {
          if (e.name !== 'AbortError') drop.replaceWith(el('small', '', t.dropperOff)); // forbidden inside some frames
        });
      });
      row.append(drop);
    }
    top.append(row);

    // Hard to read: show the ways out as they will look, do not just announce one.
    const worst = (c: Oklch): number => Math.min(99, ...slot.against.map((b) => contrast(c, b)));
    if (slot.ratio > 1 && worst(color) < slot.ratio - 0.05) {
      const first = slot.against.reduce((a, b) => (contrast(color, b) < contrast(color, a) ? b : a));
      const out: Oklch[] = [];
      for (const c of [ensureContrast(color, slot.against, slot.ratio), ensureContrast(color, slot.against, 7), readableOn(color, first, 12), { l: 1, c: 0, h: 0 }, { l: 0.15, c: 0, h: 0 }]) {
        const x = { ...toGamut(c), alpha: 1 };
        if (worst(x) >= slot.ratio - 0.05 && out.length < 3 && out.every((o) => Math.abs(o.l - x.l) > 0.04)) out.push(x);
      }
      if (out.length) {
        const row2 = el('div', 'fixes');
        out.forEach((c, i) => {
          const b = button(t.sample, 'fix-' + i, () => once(c));
          b.style.color = toHex(slot.kind === 'background' ? first : c);
          b.style.background = toHex(slot.kind === 'background' ? c : first);
          b.title = toHex(c);
          row2.append(b);
        });
        top.append(el('p', 'hard', t.hard), row2);
      }
    }

    const out = [top];
    if (mine || state.lead?.slot === key) {
      const l = state.lead!;
      const all = ways(l);
      if (all.length) {
        const sec = el('section');
        const g = el('div', 'ways');
        const way = (label: string, k: FollowKey | null, colors: Oklch[]): void => {
          const b = button(label, 'way-' + (k ?? 'none'), () => {
            if (l.key === k) return;
            remember();
            const { base, ...rest } = laid({ ...l, key: k });
            state = { ...state, base, lead: rest };
            target.apply(base);
            done();
          }, 'way');
          if (colors.length) b.prepend(dots(colors));
          b.setAttribute('aria-pressed', String(l.key === k));
          g.append(b);
        };
        for (const w of all) way(t.follow[w.key]!, w.key, [w.palette.ground, w.palette.accent, w.palette.accent2]);
        way(t.followNone, null, []);
        sec.append(el('h2', '', t.followQ), g);
        out.push(sec);
      }
    }
    const fits = el('section');
    const sw = el('div', 'sw');
    suggest({ kind: slot.kind, current: color, palette: now(), against: slot.against, ratio: slot.ratio })
      .forEach((c, i) => sw.append(swatch(c, 'suit-' + i, () => once(c))));
    fits.append(el('h2', '', t.suits), sw);
    const edited = wide ? state.edits.shared.some(([id]) => id === slot.id) : state.edits.local.some(([s, k]) => k === slot.kind && s === selectorFor(slot.here));
    if (edited) {
      fits.append(button(t.resetOne, 'reset-one', () => {
        remember();
        target.edit(slot, null, wide);
        state = { ...state, edits: target.saveEdits(), ...(mine ? { base: palette(mine.before), lead: null } : {}) };
        paint();
        done();
      }, 'text'));
    }
    out.push(fits);
    return out;
  };

  // ---- 1 or 2, only for those who want it -------------------------------------------------------------
  const pairOf = (l: Learner): [Palette, Palette] => l.nextPair().map((x) => fitPalette(x, own, mode)) as [Palette, Palette];
  const look = (i: 0 | 1): void => { compare!.at = i; state = { ...state, base: compare!.pair[i], edits: without(EVERY), lead: null }; paint(); draw(); };
  function startCompare(): void {
    const learner = createLearner({ mode, paint: (x) => fitPalette(x, own, mode) });
    compare = { learner, pair: pairOf(learner), at: 0, before: state };
    look(0);
  }
  const leaveCompare = (): void => { if (compare) { state = compare.before; compare = null; paint(); } };
  const compareView = (): HTMLElement[] => {
    const c = compare!;
    const s = el('section');
    const answer = (a: 0 | 1 | 2): void => { c.learner.choose(a); c.pair = pairOf(c.learner); look(0); };
    s.append(
      el('p', '', t.compareHow),
      choice([['1', 'c1', c.at === 0, () => look(0)], ['2', 'c2', c.at === 1, () => look(1)]], 'seg big'),
      button(t.take, 'take', () => { const chosen = state; state = c.before; compare = null; remember(); state = chosen; fresh(); done(); }, 'main wide'),
      button(t.better(c.at + 1), 'better', () => answer(c.at === 0 ? 1 : 2), 'wide'),
      button(t.neither, 'neither', () => answer(0), 'wide'),
      button(t.cancel, 'cancel', () => { leaveCompare(); draw(); }, 'text'),
    );
    return [s];
  };

  // ---- everything that is hard to read ----------------------------------------------------------------
  const notice = (): HTMLElement | null => {
    if (reading?.of !== state || !reading.found.hard.length) return null;
    const row = el('section', 'notice');
    row.append(el('b', '', t.hardCount(reading.found.hard.length)), button(t.hardShow, 'mend', startMending, 'small'));
    return row;
  };
  let timer = 0;
  const look4hard = (): void => {
    clearTimeout(timer);
    if (reading?.of === state) return;
    timer = window.setTimeout(() => {
      if (!open || picked || compare || mending || saved || peeking || dragging || busy) return;
      reading = { of: state, found: scan() };
      box.querySelector('.notice')?.remove();
      const n = notice();
      if (n) box.querySelector('[data-first]')?.before(n);
    }, 250);
  };
  const mend = (): void => {
    const m = mending!;
    const chosen = m.fixes.filter((_, i) => !m.off.has(i));
    const left = new Set(m.fixes.filter((_, i) => m.off.has(i)).flatMap((f) => f.els));
    state = { ...m.before, edits: applyFixes(target, m.before.base, m.before.edits, chosen, left) };
    draw();
  };
  function startMending(): void {
    const found = scan();
    mending = { before: state, found, fixes: fixesFor(found, target), off: new Set() };
    mend();
  }
  const leaveMending = (): void => { if (mending) { state = mending.before; mending = null; paint(); } };
  const mendView = (): HTMLElement[] => {
    const m = mending!;
    const s = el('section');
    s.append(el('p', '', m.fixes.length ? t.mendHow : t.mendNone));
    const rows = el('div', 'mends');
    m.fixes.forEach((f, i) => {
      const words = (f.els[0]!.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 40);
      const b = button('', 'fix-row-' + i, () => { if (!m.off.delete(i)) m.off.add(i); mend(); }, 'mend');
      const sample = (c: Oklch, cls: string): HTMLElement => {
        const x = el('span', cls, words);
        x.dir = 'auto';
        x.style.color = toHex(c);
        x.style.background = toHex(f.on);
        return x;
      };
      b.append(sample(f.from, ''), sample(f.to, 'new'));
      b.setAttribute('aria-pressed', String(!m.off.has(i)));
      b.setAttribute('aria-label', t.mendRow(words, f.els.length));
      const foot = el('div', 'mend-f');
      let at = -1;
      foot.append(el('small', '', m.off.has(i) ? t.mendOff : t.mendOn(f.els.length)), button(t.where, 'where-' + i, () => {
        const there = f.els.filter((e) => e.isConnected);
        const e = there[(at = (at + 1) % there.length)];
        if (!e) return;
        e.scrollIntoView({ block: innerWidth <= PHONE ? 'start' : 'center', behavior: 'instant' });
        outline(e);
      }, 'text'));
      const item = el('div', 'mend-i');
      item.append(b, foot);
      rows.append(item);
    });
    s.append(rows);
    if (m.found.unsure.length) s.append(el('p', 'tip', t.unsure(m.found.unsure.length)));
    return [s];
  };

  // ---- saving -----------------------------------------------------------------------------------------
  async function save(): Promise<void> {
    if (busy) return;
    busy = true;
    covered = 1;
    enough = false;
    trouble = '';
    store();
    picked = null;
    draw();
    try { saved = await onSave(state.base, t, { enough: () => enough, count: (n) => { covered = n; draw(); } }); } catch { trouble = t.saveFailed; }
    busy = false;
    draw();
    box.querySelector<HTMLElement>('[data-key=copy]')?.focus({ preventScroll: true });
  }
  const savedView = (s: Saved): HTMLElement[] => {
    const sec = el('section', 'saved');
    const line = el('code', 'line', s.text);
    if (s.pages && s.pages > 1) sec.append(el('p', 'count', t.savedPages(s.pages)));
    if (s.files.length) sec.append(el('code', 'files', s.files.length > 3 ? [...s.files.slice(0, 2), s.files[2]!.replace(/[^/]+$/, `(${s.files.length - 2})`)].join('  ') : s.files.join('  ')));
    if (s.missed?.length) sec.append(el('p', 'tip', t.missed(s.missed.slice(0, 5).join('  '))));
    if (s.left) sec.append(el('p', 'tip', t.left(s.left)));
    if (s.next) sec.append(el('p', '', s.next));
    const copy = button(t.copy, 'copy', () => {
      navigator.clipboard.writeText(s.text).then(() => { copy.textContent = t.copied; }, () => {
        const r = document.createRange();
        r.selectNodeContents(line);
        getSelection()?.removeAllRanges();
        getSelection()?.addRange(r);
      });
    }, 'main wide');
    sec.append(line, copy, button(t.goOn, 'go-on', () => { saved = null; draw(); }, 'wide'));
    return [sec];
  };

  // ---- drawing ----------------------------------------------------------------------------------------
  const nameOf = (e: Element): string => {
    const text = (e.textContent ?? '').trim().replace(/\s+/g, ' ');
    return !text ? (e.closest('svg') ? t.drawing : t.section) : text.length > 26 ? text.slice(0, 24) + '…' : text;
  };
  function draw(): void {
    const light = (state.base ?? own).ground.l > 0.55;
    host.dataset['mode'] = light ? 'light' : 'dark';
    host.dir = t.dir;
    host.lang = lang;
    box.setAttribute('aria-label', t.tool);
    box.hidden = !open;
    tab.hidden = open;
    if (picked && !picked.isConnected) picked = null;
    if (mending) picked = null;
    const slots = open && picked ? target.inspect(picked) : [];
    if (!slots.length) picked = null;
    sheet.style.display = open && !compare && !saved && !mending ? '' : 'none';
    outline(picked);
    if (!open) { drawTab(); keepInside(); return; }

    const view = mending ? 'mend' : compare ? 'compare' : saved ? 'saved' : picked ? 'pick' : 'page';
    const focus = (shadow.activeElement as HTMLElement | null)?.dataset['key'];
    const scroll = box.dataset['view'] === view ? (box.querySelector('.body')?.scrollTop ?? 0) : 0;
    box.dataset['view'] = view;

    const head = el('header');
    if (view === 'page') { const name = el('strong', '', 'Second Coat'); name.insertAdjacentHTML('afterbegin', MARK); name.dir = 'ltr'; head.append(name); }
    else {
      const back = button(t.page, 'back', () => { leaveCompare(); leaveMending(); saved = null; picked = null; draw(); }, 'icon', svg(t.dir === 'rtl' ? 'm9 5 7 7-7 7' : 'm15 5-7 7 7 7'));
      const name = el('strong', '', view === 'mend' ? t.mendTitle : view === 'compare' ? t.compareTitle : view === 'saved' ? t.savedTitle : nameOf(picked!));
      if (view === 'pick') name.dir = 'auto';
      head.append(back, name);
    }
    head.append(el('span', 'grow'));
    if (view === 'pick' && picked!.parentElement && picked!.parentElement !== document.documentElement) {
      head.append(button(t.parent, 'parent', () => choose(picked!.parentElement), 'icon', ICON.up));
    }
    if (view === 'page' || view === 'pick') {
      const undo = button(t.undo, 'undo', () => walk(past, future), 'icon', ICON.undo);
      const redo = button(t.redo, 'redo', () => walk(future, past), 'icon', ICON.redo);
      undo.disabled = !past.length;
      redo.disabled = !future.length;
      head.append(undo, redo);
    }
    const eye = button(t.original, 'eye', () => {}, 'icon', ICON.eye);
    eye.onpointerdown = () => peek(true);
    for (const e of ['pointerup', 'pointerleave', 'pointercancel', 'blur']) eye.addEventListener(e, () => peek(false));
    eye.onkeydown = (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); peek(true); } };
    eye.onkeyup = () => peek(false);
    eye.oncontextmenu = (e) => e.preventDefault();
    head.append(eye, button(t.hide, 'hide', () => toggle(false), 'icon', ICON.hide));
    head.addEventListener('pointerdown', drag);

    const body = el('div', 'body');
    body.append(...(mending ? mendView() : compare ? compareView() : saved ? savedView(saved) : picked ? pickView(slots) : pageView()));
    const foot = el('footer');
    if (view === 'mend') {
      const m = mending!;
      const n = m.fixes.filter((_, i) => !m.off.has(i)).reduce((a, f) => a + f.els.length, 0);
      const go = button(t.mendAll(n), 'mend-all', () => { const fixed = state; state = m.before; mending = null; remember(); state = fixed; done(); }, 'main');
      go.disabled = n === 0;
      foot.append(go, button(t.back, 'mend-back', () => { leaveMending(); draw(); }));
    }
    if (view === 'page' || view === 'pick') {
      const keep = button(busy ? (covered > 1 ? t.savingPages(covered) : t.saving) : t.save, 'save', () => void save(), 'main');
      const reset = button(t.reset, 'reset', () => {
        remember();
        state = { base: null, edits: { shared: [], local: [] }, decor: target.decor, lead: null };
        batch = 0;
        paint();
        fresh();
        done();
      });
      keep.disabled = reset.disabled = !touched() || busy;
      foot.append(keep, busy ? button(t.enough, 'enough', () => { enough = true; }) : reset);
    }
    box.replaceChildren(head, body, ...(trouble ? [el('p', 'bad', trouble)] : []), foot);
    body.scrollTop = scroll;
    if (view === 'page') { const n = notice(); if (n) body.querySelector('[data-first]')?.before(n); look4hard(); }
    if (focus) box.querySelector<HTMLElement>(`[data-key="${focus}"]`)?.focus({ preventScroll: true });
    keepInside();
  }
  const drawTab = (): void => {
    const p = now();
    tab.replaceChildren(dots([p.accent, p.accent2, p.ground]), el('b', '', 'Second Coat'));
    if (matchMedia('(hover:hover)').matches) tab.append(el('small', '', 'Alt + 1'));
    tab.setAttribute('aria-label', t.show);
  };
  tab.onclick = () => toggle(true);

  /** Hiding is not closing: the colors stay, and so does everything done so far. */
  function toggle(to = !open): void {
    if (to === open) return;
    leaveCompare();
    leaveMending();
    open = to;
    live.textContent = to ? '' : t.hidden;
    done();
    (to ? box.querySelector<HTMLElement>('[data-key=hide]') : tab)?.focus({ preventScroll: true });
  }

  let peeking = false;
  function peek(on: boolean): void {
    if (on === peeking) return;
    peeking = on;
    if (on) target.restore();
    else paint();
  }

  // ---- moving the panel ---------------------------------------------------------------------------------
  function drag(e: PointerEvent): void {
    if ((e.target as Element).closest('button') || innerWidth <= PHONE) return;
    const r = box.getBoundingClientRect();
    const [dx, dy] = [e.clientX - r.left, e.clientY - r.top];
    const head = e.currentTarget as HTMLElement;
    head.setPointerCapture(e.pointerId); // or the page under a fast hand would take the moves
    dragging = true;
    const move = (m: PointerEvent): void => { place = { x: m.clientX - dx, y: m.clientY - dy }; keepInside(); };
    head.addEventListener('pointermove', move);
    head.addEventListener('lostpointercapture', () => { dragging = false; head.removeEventListener('pointermove', move); }, { once: true });
    e.preventDefault();
  }
  function keepInside(): void {
    room.style.height = open && innerWidth <= PHONE ? `${box.offsetHeight}px` : '0';
    if (!place || innerWidth <= PHONE) { box.style.cssText = ''; return; }
    const x = Math.min(Math.max(8, place.x), innerWidth - box.offsetWidth - 8);
    const y = Math.min(Math.max(8, place.y), innerHeight - 160);
    box.style.cssText = `inset-inline:auto;left:${x}px;top:${y}px;bottom:auto;max-height:${innerHeight - y - 8}px`;
  }

  // ---- pointing at the page -----------------------------------------------------------------------------
  const frame = document.createElement('div');
  frame.style.cssText = 'position:fixed;pointer-events:none;z-index:2147483646;border:2px solid #161616;outline:2px solid #fff;border-radius:3px;display:none';
  // A clear sheet over the page while the panel is open. Without it a button would show its hover
  // color instead of its own, and links would leave the page.
  const sheet = document.createElement('div');
  sheet.style.cssText = 'position:fixed;inset:0;z-index:2147483600;cursor:pointer';
  // On a phone the panel stands on the page. Room to scroll the end of the page out from under it.
  const room = document.createElement('div');
  for (const x of [frame, sheet, room]) x.setAttribute('data-secondcoat', '');

  const outline = (e: Element | null): void => {
    if (!e) { frame.style.display = 'none'; return; }
    const r = e.getBoundingClientRect();
    Object.assign(frame.style, { display: 'block', left: `${r.left - 3}px`, top: `${r.top - 3}px`, width: `${r.width + 2}px`, height: `${r.height + 2}px` });
  };
  const under = (e: MouseEvent): Element | null => {
    sheet.style.pointerEvents = 'none';
    const found = document.elementFromPoint(e.clientX, e.clientY);
    sheet.style.pointerEvents = '';
    return found?.closest('[data-secondcoat]') ? null : found;
  };
  const choose = (e: Element | null): void => {
    picked = e;
    kind = null;
    scope = null;
    draw();
    // On a phone the panel covers half the page. Keep the thing in sight.
    if (picked && innerWidth <= PHONE) {
      const r = picked.getBoundingClientRect();
      const free = box.getBoundingClientRect().top;
      if (r.top < 0 || r.bottom > free - 12) scrollBy({ top: r.top - Math.max(12, (free - r.height) / 2), behavior: 'instant' });
      outline(picked);
    }
  };
  const onSheet = (e: Event): boolean => e.composedPath()[0] === sheet;
  const swallow = (e: Event): void => {
    if (!onSheet(e)) return;
    if (e.type !== 'pointerdown') e.preventDefault(); // a finger has to be able to scroll
    e.stopImmediatePropagation();
    if (e.type === 'click') { const hit = under(e as MouseEvent); choose(hit === picked ? null : hit); }
  };
  const onMove = (e: PointerEvent): void => {
    if (onSheet(e)) { e.stopImmediatePropagation(); if (e.pointerType === 'mouse') outline(under(e) ?? picked); } else if (frame.style.display !== 'none') outline(picked);
  };

  const onKey = (e: KeyboardEvent): void => {
    if (e.altKey && !e.ctrlKey && !e.metaKey && (e.code === 'Digit1' || e.code === 'Numpad1')) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!e.repeat) toggle();
      return;
    }
    const from = e.composedPath()[0];
    if (!open || (from instanceof Element && from.matches(EDITABLE))) return;
    const act = (f: () => void): void => { e.preventDefault(); e.stopImmediatePropagation(); f(); };
    if ((e.ctrlKey || e.metaKey) && (e.code === 'KeyZ' || e.code === 'KeyY')) {
      if (!compare && !saved && !mending) act(() => (e.code === 'KeyY' || e.shiftKey ? walk(future, past) : walk(past, future)));
    } else if (e.ctrlKey || e.metaKey || e.altKey) return;
    else if (e.key === 'Escape' && picked) act(() => choose(null));
    else if (e.key === 'Escape' && mending) act(() => { leaveMending(); draw(); });
    else if (compare && (e.code === 'Digit1' || e.code === 'Digit2')) act(() => look(e.code === 'Digit1' ? 0 : 1));
  };
  const onScroll = (): void => outline(picked);
  const onSize = (): void => { outline(picked); keepInside(); };
  const onBlur = (): void => peek(false);
  const MOUSE = ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click', 'dblclick', 'auxclick'];
  for (const type of MOUSE) addEventListener(type, swallow, true);
  addEventListener('pointermove', onMove, true);
  addEventListener('keydown', onKey, true);
  addEventListener('scroll', onScroll, true);
  addEventListener('resize', onSize);
  addEventListener('blur', onBlur);

  document.documentElement.append(room, sheet, frame, host);
  if (touched()) paint();
  fresh();
  draw();

  return {
    host,
    toggle,
    refresh() {
      if (location.pathname !== address) {
        // Another page of the same site: the colors come along, changes to single elements do not.
        address = location.pathname;
        path = nameIn(marks, address);
        leaveCompare();
        leaveMending();
        state = { ...state, edits: { ...state.edits, local: pages[nameIn(pages, path)] ?? [] } };
        past = [];
        future = [];
        paint();
      }
      const at = shadow.activeElement;
      if (dragging || peeking || (at instanceof Element && at.matches(EDITABLE))) return;
      draw();
    },
    remove() {
      for (const type of MOUSE) removeEventListener(type, swallow, true);
      removeEventListener('pointermove', onMove, true);
      removeEventListener('keydown', onKey, true);
      removeEventListener('scroll', onScroll, true);
      removeEventListener('resize', onSize);
      removeEventListener('blur', onBlur);
      room.remove(); sheet.remove(); frame.remove(); host.remove();
    },
  };
}
