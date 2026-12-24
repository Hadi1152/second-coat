import {
  findColors, formatLike, keepContrast, mapSite, parseColor, readableOn, readSite, toCss, toHex,
  type Oklch, type Palette, type Role, type SiteReading, type SlotKind,
} from '@secondcoat/core';
import { paintedBehind, paintedContrast, pointedAt, takeInventory, type Decl, type Inventory, type Kind } from './inventory.js';
import {
  InlineStyles, LocalEdits, PROPERTY, readSlots, selectorFor, withoutMotion,
  type Decor, type Target,
} from './target.js';

/** Everything the command line needs to write the files. Plain JSON. */
export interface SiteReport {
  page: string;
  mode: string;
  roles: { role: Role; from: string; to: string }[];
  variables: { name: string; selector: string; conditions: string[]; from: string; to: string }[];
  literals: { from: string; to: string; kind: string; places: string[] }[];
  /** Direct colors as rules that can simply be loaded after the site's own CSS. */
  rules: { selector: string; conditions: string[]; prop: string; value: string; important: boolean; here?: boolean }[];
  /** Whole animations, because a second one of the same name replaces the first. */
  keyframes: string[];
  overrides: { selector: string; prop: string; value: string; why: 'readable' | 'by hand' | 'no gradients' | 'no glow' }[];
  kept: string[];
  blockedSheets: number;
  decor: Decor;
  /** One document for every page, so a style loaded once stays. */
  app: boolean;
}

export interface SiteTarget extends Target {
  readonly blockedSheets: number;
  readonly reading: SiteReading;
  report(palette: Palette | null): SiteReport;
  /** Look for styles that appeared since. Returns true when there were any. */
  refresh(): boolean;
  stop(): void;
}

const KIND_OF: Record<SlotKind, Kind> = { background: 'bg', text: 'text', border: 'border', fill: 'svg', stroke: 'svg' };

/** Recolors the page it runs in, by changing values in its own style sheets. */
export function siteTarget(options: { onRefresh?: () => void } = {}): SiteTarget {
  const root = document.documentElement;
  let inv: Inventory = takeInventory();
  let reading = readSite(inv.uses);
  const first = { palette: reading.palette, mode: reading.mode };
  const decor: Decor = { gradients: inv.gradients.length > 0, glow: inv.glows.length > 0 };
  let decorNow: Decor = decor;
  const edits = new Map<string, Oklch>();
  const painted = new Set<string>(); // edits made on a background
  const local = new LocalEdits();
  const inline = new InlineStyles();
  const late = new Map<Element, string>();
  let current: Palette | null = null;
  let on = false; // whether the page shows our colors now

  const compose = (d: Decl, colors: Map<string, Oklch>): string => {
    let out = '';
    let at = 0;
    for (const s of d.segments) {
      const from = byId(s.id);
      const to = colors.get(s.id);
      out += d.value.slice(at, s.start) + (to && to !== from ? formatLike(s.text, to, s.bare) : s.text);
      at = s.end;
    }
    return out + d.value.slice(at);
  };
  let index = new Map(inv.uses.map((u) => [u.id, u.color]));
  const byId = (id: string): Oklch | undefined => index.get(id);
  const written = new Map<Decl, string>();
  const write = (colors: Map<string, Oklch>): void => {
    for (const d of inv.decls) {
      if (!d.segments.length) continue;
      const v = compose(d, colors);
      if (v === (written.get(d) ?? d.value)) continue;
      d.write(v);
      written.set(d, v);
    }
  };
  const map = (p: Palette | null) => mapSite({ uses: inv.uses, reading, texts: inv.texts, target: p, edits, painted });

  const flat = (el: Element): string | null => {
    const c = findColors(getComputedStyle(el).backgroundImage)[0]?.color;
    return c ? `linear-gradient(${toHex(c)},${toHex(c)})` : null;
  };
  const decorate = (): void => {
    if (!decorNow.gradients) for (const el of inv.gradients) { const v = flat(el); if (v) inline.set(el, 'background-image', v); }
    if (!decorNow.glow) for (const el of inv.glows) for (const p of ['box-shadow', 'text-shadow', 'filter']) inline.set(el, p, 'none');
  };
  const paint = (): void => {
    on = true;
    inline.clear();
    const { colors, exceptions } = map(current);
    write(colors);
    for (const [i, c] of exceptions) for (const el of inv.texts[i]!.elements) inline.set(el, 'color', toHex(c));
    decorate();
    local.paint(inline);
    // Colors the page mixes itself could not be foreseen. Look at the result, then help the text that lost.
    const last = new Map(late);
    late.clear();
    const crossed = current !== null && (current.ground.l > 0.55) !== (reading.palette.ground.l > 0.55);
    for (const { el, id, had } of inv.mixed) {
      if (!el.isConnected || local.get(el, 'text') || (edits.has(id) && !painted.has(id))) continue;
      if (pointedAt(el)) { if (last.has(el)) late.set(el, last.get(el)!); continue; }
      const need = Math.min(crossed ? 5 : Infinity, keepContrast(had));
      const now = paintedContrast(el);
      if (now === null || now >= need - 0.05) continue;
      late.set(el, toHex(readableOn({ ...parseColor(getComputedStyle(el).color)!, alpha: 1 }, paintedBehind(el)!, need)));
    }
    for (const [el, hex] of late) inline.set(el, 'color', hex);
  };
  const unpaint = (): void => {
    on = false;
    inline.clear();
    write(index);
  };

  const rescan = (): void => {
    const was = on;
    withoutMotion(root, () => {
      unpaint();
      inv = takeInventory();
      index = new Map(inv.uses.map((u) => [u.id, u.color]));
      written.clear();
      // What was settled stays settled. A button that happens to be hovered now, or a longer list,
      // must not change the job of a color in the middle of a session.
      const fresh = readSite(inv.uses);
      const roles = new Map(fresh.roles);
      for (const [id, guess] of reading.roles) if (guess.role && roles.has(id)) roles.set(id, guess);
      reading = { ...reading, roles };
      if (was) paint();
    });
    options.onRefresh?.();
  };

  // ---- pages that keep changing: hot reload, client-side navigation, CSS in JS ---------------

  const ruleCount = (): number => {
    let n = document.styleSheets.length * 1000;
    for (const s of document.styleSheets) try { n += s.cssRules.length; } catch { /* another site's sheet */ }
    return n;
  };
  let rules = ruleCount();
  let timer = 0;
  const later = (): void => {
    clearTimeout(timer);
    timer = window.setTimeout(() => { rules = ruleCount(); rescan(); }, 150);
  };
  const ours = (n: Node): boolean => n instanceof Element && (n.closest('[data-secondcoat]') !== null || n.hasAttribute('data-skip'));
  const watch = new MutationObserver((list) => {
    if (list.some((m) => [...m.addedNodes].some((n) => n.nodeType === 1 && !ours(n)) || (m.target.parentNode as Element | null)?.localName === 'style')) later();
  });
  watch.observe(root, { childList: true, subtree: true, characterData: true });
  const poll = window.setInterval(() => { if (ruleCount() !== rules) later(); }, 1000);
  const loaded = (e: Event): void => { if ((e.target as Element).localName === 'link') later(); };
  document.addEventListener('load', loaded, true);
  addEventListener('resize', later);

  // --------------------------------------------------------------------------------------------

  const effective = (p: Palette | null): Palette => {
    const { colors } = map(p);
    const out = { ...(p ?? reading.palette) };
    for (const role of Object.keys(out) as (keyof Palette)[]) {
      const use = inv.uses.find((u) => reading.roles.get(u.id)?.role === role && u.color === reading.palette[role]);
      const c = use && colors.get(use.id);
      if (c && edits.has(use.id)) out[role] = c;
    }
    return out;
  };

  return {
    original: first.palette, mode: first.mode, canSwitchMode: false, decor,
    get blockedSheets() { return inv.blocked; },
    get reading() { return reading; },
    apply(p) { current = p; withoutMotion(root, paint); },
    restore() { withoutMotion(root, unpaint); },
    setDecor(d) { decorNow = d; if (on) withoutMotion(root, paint); },
    effective,
    roleOf: (id) => reading.roles.get(id)?.role ?? null,
    textColor(element) {
      const id = local.get(element, 'text') ? null : inv.owner(element, 'text');
      const use = id && inv.uses.find((u) => u.id === id);
      return use && !use.backgroundArea && !use.buttonArea && !use.border && !painted.has(id) && (use.color.alpha ?? 1) > 0.99 ? id : null;
    },

    inspect(element) {
      if (element.closest('[data-secondcoat]')) return [];
      const colors = map(on ? current : null).colors;
      return readSlots(element, (owner, kind) => {
        if (local.get(owner, kind)) return null;
        const id = inv.owner(owner, KIND_OF[kind]);
        return id && colors.has(id) ? { id, role: reading.roles.get(id)?.role ?? null, count: Math.max(1, inv.count(id)) } : null;
      });
    },
    edit(slot, color, everywhere) {
      if (everywhere && slot.id) {
        if (color) edits.set(slot.id, color);
        else edits.delete(slot.id);
        if (color && slot.kind === 'background') painted.add(slot.id);
        else painted.delete(slot.id);
      } else local.set(slot.here, slot.kind, color);
      withoutMotion(root, paint);
    },
    get editCount() { return edits.size + local.count; },
    saveEdits: () => ({ shared: [...edits].map(([id, c]) => (painted.has(id) ? [id, toHex(c), 'background'] : [id, toHex(c)])), local: local.save() }),
    loadEdits(e) {
      edits.clear();
      painted.clear();
      for (const [id, hex, kind] of e.shared) {
        edits.set(id, parseColor(hex)!);
        if (kind === 'background') painted.add(id);
      }
      local.load(e.local);
    },

    refresh() { const before = ruleCount(); rescan(); return before !== rules; },
    stop() {
      watch.disconnect();
      clearInterval(poll);
      clearTimeout(timer);
      document.removeEventListener('load', loaded, true);
      removeEventListener('resize', later);
    },

    report(p) {
      const { colors, exceptions } = map(p);
      const moved = (id: string): boolean => colors.get(id) !== byId(id);
      const variables: SiteReport['variables'] = [];
      const literals = new Map<string, SiteReport['literals'][number]>();
      const set = new Set<string>(); // variables written so far
      for (const d of inv.decls) {
        const name = `${d.selector}|${d.prop}`;
        // Loaded last, a new value also beats the site's own later ones (inside @supports). Repeat those.
        const again = d.kind === 'var' && set.has(name);
        if (!again && !d.segments.some((s) => moved(s.id))) continue;
        if (d.kind === 'var' && d.selector) {
          set.add(name);
          variables.push({ name: d.prop, selector: d.selector, conditions: d.conditions, from: d.value.trim(), to: compose(d, colors).trim() });
          continue;
        }
        for (const s of d.segments) {
          if (!moved(s.id)) continue;
          const item = literals.get(s.id) ?? {
            from: s.bare ? toHex(byId(s.id)!) : s.text, to: toHex(colors.get(s.id)!), kind: d.kind, places: [],
          };
          const where = d.selector ? `${d.source} ${d.selector} { ${d.prop} }` : `${selectorFor(d.elements[0]!)} (${d.source}, ${d.prop})`;
          if (item.places.length < 12 && !item.places.includes(where)) item.places.push(where);
          literals.set(s.id, item);
        }
      }

      // Loaded last, a rule also beats later rules of equal weight that used to win over it
      // (.btn-danger after .btn). So those are repeated too, unchanged.
      const FAMILY: Partial<Record<Kind, string>> = { bg: 'bg', gradient: 'bg', text: 'text', border: 'border', svg: 'svg', shadow: 'shadow' };
      const rules: SiteReport['rules'] = [];
      const taken: { family: string; elements: Set<Element> }[] = [];
      for (const d of inv.decls) {
        const family = FAMILY[d.kind];
        if (!family || d.frames) continue;
        const changed = d.segments.some((s) => moved(s.id));
        if (!changed && !taken.some((x) => x.family === family && d.elements.some((e) => x.elements.has(e)))) continue;
        if (changed) taken.push({ family, elements: new Set(d.elements) });
        const inlineOnly = d.source === 'style=""' || d.source === 'svg';
        if (inlineOnly && !changed) continue;
        rules.push({
          selector: d.selector || selectorFor(d.elements[0]!), conditions: d.conditions,
          prop: d.prop, value: compose(d, colors).trim(), important: d.important || inlineOnly, ...(d.selector ? {} : { here: true }),
        });
      }

      const overrides: SiteReport['overrides'] = [];
      const add = (els: Element[], prop: string, value: string, why: SiteReport['overrides'][number]['why']): void => {
        for (const selector of selectorsFor(els)) {
          if (!overrides.some((o) => o.selector === selector && o.prop === prop)) overrides.push({ selector, prop, value, why });
        }
      };
      const byColor = new Map<string, Element[]>();
      for (const [i, c] of exceptions) {
        // A color set by hand wins, and must not meet a second rule for the same element.
        const els = inv.texts[i]!.elements.filter((e) => !local.get(e, 'text'));
        byColor.set(toHex(c), [...(byColor.get(toHex(c)) ?? []), ...els]);
      }
      for (const [el, hex] of late) byColor.set(hex, [...(byColor.get(hex) ?? []), el]);
      for (const [hex, els] of byColor) add(els, 'color', hex, 'readable');
      if (decor.gradients && !decorNow.gradients) {
        const flats = new Map<string, Element[]>();
        for (const el of inv.gradients) { const v = findColors(getComputedStyle(el).backgroundImage)[0]; if (v) flats.set(toHex(v.color), [...(flats.get(toHex(v.color)) ?? []), el]); }
        for (const [hex, els] of flats) add(els, 'background-image', `linear-gradient(${hex}, ${hex})`, 'no gradients');
      }
      if (decor.glow && !decorNow.glow) add(inv.glows, 'box-shadow', 'none', 'no glow');
      for (const [selector, kind, hex, flat] of local.save()) {
        overrides.push({ selector, prop: PROPERTY[kind], value: hex, why: 'by hand' });
        if (flat) overrides.push({ selector, prop: 'background-image', value: 'none', why: 'by hand' });
      }

      const target = effective(p);
      return {
        page: location.pathname, app: isApp(), mode: first.mode, decor: decorNow, blockedSheets: inv.blocked,
        roles: (Object.keys(target) as (keyof Palette)[]).map((role) => ({ role, from: toHex(reading.palette[role]), to: toCss(target[role]) })),
        variables, literals: [...literals.values()], rules, overrides,
        // Read from the page itself, which shows the new colors at this moment.
        keyframes: [...new Set(inv.decls.filter((d) => d.frames && d.segments.some((s) => moved(s.id))).map((d) => d.frames!.cssText))],
        kept: [...new Set(inv.uses.filter((u) => reading.roles.get(u.id)?.because === 'unsure' && inv.count(u.id) > 0).map((u) => u.names?.[0] ? `--${u.names[0]}: ${toHex(u.color)}` : toHex(u.color)))],
      };
    },
  };
}

const isApp = (): boolean => !!document.querySelector(
  '#__next,#__nuxt,#root,#app,#svelte,next-route-announcer,script[src*="/_next/"],script[src*="/_nuxt/"],script[src="/@vite/client"]',
);

/** Short class selectors when they hit exactly these elements, exact paths otherwise. */
function selectorsFor(els: Element[]): string[] {
  const left = new Set(els);
  const out: string[] = [];
  for (const el of els) {
    if (!left.has(el)) continue;
    const classes = [...el.classList].map((c) => '.' + CSS.escape(c)).join('');
    const short = classes ? el.localName + classes : '';
    const hits = short ? [...document.querySelectorAll(short)] : [];
    if (short && hits.every((h) => els.includes(h))) {
      out.push(short);
      hits.forEach((h) => left.delete(h));
    } else {
      out.push(selectorFor(el));
      left.delete(el);
    }
  }
  return out;
}
