import {
  contrast, deltaE, findColors, flatten, NEUTRAL_CHROMA, parseBare, parseColor, toHex,
  type BareSpace, type ColorUse, type Layer, type Oklch,
} from '@secondcoat/core';

export type Kind = 'bg' | 'text' | 'border' | 'shadow' | 'gradient' | 'svg' | 'var';

interface Segment {
  start: number;
  end: number;
  text: string;
  id: string;
  bare?: BareSpace;
}

/** One CSS declaration that holds colors, or points at variables that do. */
export interface Decl {
  prop: string;
  kind: Kind;
  value: string;
  segments: Segment[];
  /** Variables it reads. */
  vars: string[];
  /** Elements it applies to now. Empty for keyframes and classes this page does not use. */
  elements: Element[];
  /** Applies only on hover, focus... */
  state: boolean;
  selector: string;
  conditions: string[];
  source: string;
  important: boolean;
  /** Set for colors inside an animation. */
  frames?: CSSKeyframesRule;
  write(value: string): void;
}

/** Text elements that share one text color and one background. */
export interface TextGroup {
  text: string;
  /** One list per gradient stop, usually just one. */
  behind: Layer[][];
  elements: Element[];
}

export interface Inventory {
  uses: ColorUse[];
  decls: Decl[];
  texts: TextGroup[];
  /** Text on a color the page mixes itself (color-mix). Its contrast is only known once it is painted. */
  mixed: MixedText[];
  /** Style sheets from another site that the browser will not let us read. */
  blocked: number;
  gradients: Element[];
  glows: Element[];
  /** Which shared color an element shows in one of its slots. */
  owner(el: Element, kind: Kind): string | null;
  /** How many elements show a color. */
  count(id: string): number;
}

let next = 0;
const ids = new WeakMap<Element, number>();
const nodeId = (el: Element): number => {
  if (!ids.has(el)) ids.set(el, next++);
  return ids.get(el)!;
};

/** Marks our own nodes, so that they never count as part of the page. */
export const SKIP = 'data-secondcoat';

const KINDS: readonly (readonly [RegExp, Kind])[] = [
  [/^--/, 'var'],
  [/^(background-image|mask|border-image|list-style-image)/, 'gradient'],
  [/^(background(-color)?|accent-color)$/, 'bg'],
  [/shadow$|^(-webkit-)?(backdrop-)?filter$/, 'shadow'],
  [/^(color|caret-color|-webkit-text-(fill|stroke)-color|text-decoration(-color)?|text-emphasis-color)$/, 'text'],
  [/^(fill|stroke|stop-color|flood-color|lighting-color)$/, 'svg'],
  [/^(border|outline|column-rule)/, 'border'],
];
const SHORTHANDS = [
  'background', 'border', 'border-color', 'border-top', 'border-right', 'border-bottom', 'border-left',
  'border-inline', 'border-block', 'border-inline-start', 'border-inline-end', 'border-block-start', 'border-block-end',
  'outline', 'text-decoration', 'column-rule',
];
const STATES = /:(hover|focus-visible|focus-within|focus|active|visited|target|checked|disabled|open|popover-open)(?![\w-])/g;
const PSEUDO_ELEMENT = /::?(before|after|placeholder|selection|marker|first-line|first-letter|backdrop|file-selector-button|-(?:webkit|moz)-[\w-]+)(\([^)]*\))?/g;
const INTERACTIVE = 'a[href],a[role],a[onclick],button,[role=button],input[type=submit],input[type=button],summary,.btn,.button';
const VAR = /var\(\s*(--[\w-]+)/g;
const BARE_USE = /\b(hsl|rgb|oklch)a?\(\s*var\(\s*(--[\w-]+)/g;
const MAX_ELEMENTS = 5000;

const near = (a: Oklch, b: Oklch): boolean => deltaE(a, b) < 0.007;
const opaque = (c: Oklch): number => c.alpha ?? 1;

interface Raw {
  prop: string;
  value: string;
  elements: Element[];
  state: boolean;
  selector: string;
  conditions: string[];
  source: string;
  important?: boolean;
  frames?: CSSKeyframesRule;
  write(value: string): void;
}

/** Read every color in the page and how it is used. Changes nothing. */
export function takeInventory(): Inventory {
  const raws: Raw[] = [];
  let blocked = 0;

  // ---- 1. Every declaration that mentions a color or a variable -----------------------------

  const styleDecls = (style: CSSStyleDeclaration, base: Omit<Raw, 'prop' | 'value' | 'write'>): void => {
    const add = (prop: string, value: string): void => {
      if (!KINDS.some(([re]) => re.test(prop))) return;
      const priority = style.getPropertyPriority(prop);
      raws.push({ ...base, prop, value, important: priority !== '', write: (v) => style.setProperty(prop, v, priority) });
    };
    const done = new Set<string>();
    for (const prop of [...style]) {
      const value = style.getPropertyValue(prop);
      if (value) add(prop, value);
      else {
        // A shorthand with var() inside hides its parts: read and write the shorthand itself.
        for (const short of SHORTHANDS) {
          if (done.has(short) || !prop.startsWith(short.split('-')[0]!)) continue;
          const whole = style.getPropertyValue(short);
          if (!whole) continue;
          done.add(short);
          add(short, whole);
        }
      }
    }
  };

  const match = (selector: string, roots: Element[] | null): { elements: Element[]; state: boolean } => {
    const state = STATES.test(selector) || PSEUDO_ELEMENT.test(selector);
    STATES.lastIndex = PSEUDO_ELEMENT.lastIndex = 0;
    const plain = selector
      .replace(PSEUDO_ELEMENT, '').replace(STATES, '')
      .replace(/(^|[\s,>+~(])(?=[\s,>+~)]|$)/g, '$1*').replace(/\*\*/g, '*');
    try {
      const elements = roots
        ? roots.flatMap((r) => [...(r.matches(plain) ? [r] : []), ...r.querySelectorAll(plain)])
        : [...document.querySelectorAll(plain)];
      return { elements: elements.filter((e) => !e.closest(`[${SKIP}]`)), state };
    } catch {
      return { elements: [], state };
    }
  };

  const walk = (rules: CSSRuleList, source: string, conditions: string[], parent: string, roots: Element[] | null): void => {
    for (const rule of rules) {
      const r = rule as CSSRule & {
        style?: CSSStyleDeclaration; selectorText?: string; conditionText?: string; start?: string | null;
        cssRules?: CSSRuleList; styleSheet?: CSSStyleSheet | null; media?: MediaList; keyText?: string; name?: string;
      };
      if (r.styleSheet) {
        try { walk(r.styleSheet.cssRules, r.styleSheet.href ?? source, conditions, '', roots); } catch { blocked++; }
        continue;
      }
      if (rule instanceof CSSMediaRule && !matchMedia(r.media!.mediaText).matches) continue;
      if (typeof CSSSupportsRule !== 'undefined' && rule instanceof CSSSupportsRule && !CSS.supports(r.conditionText!)) continue;
      const kind = rule.constructor.name;
      if (kind === 'CSSPropertyRule' || kind === 'CSSFontFaceRule' || kind === 'CSSPageRule') continue;

      let selector = parent;
      if (r.selectorText !== undefined) {
        selector = r.selectorText;
        if (parent) selector = selector.includes('&') ? selector.replaceAll('&', `:is(${parent})`) : `:is(${parent}) :is(${selector})`;
      }
      if (r.style) {
        const frame = r.keyText !== undefined;
        const m = frame ? { elements: [], state: true } : match(selector, roots);
        styleDecls(r.style, {
          ...m, selector: frame ? r.keyText! : selector, conditions, source,
          ...(frame ? { frames: r.parentRule as CSSKeyframesRule } : {}),
        });
      }
      if (r.cssRules) {
        const scope = kind === 'CSSScopeRule' && r.start ? [...document.querySelectorAll(r.start)] : roots;
        const label =
          kind === 'CSSMediaRule' ? `@media ${r.media!.mediaText}`
          : kind === 'CSSSupportsRule' ? `@supports ${r.conditionText}`
          : kind === 'CSSContainerRule' ? `@container ${r.conditionText}`
          : kind === 'CSSScopeRule' ? `@scope (${r.start})`
          : kind === 'CSSLayerBlockRule' && r.name ? `@layer ${r.name}`
          : kind === 'CSSKeyframesRule' ? `@keyframes ${r.name}` : '';
        walk(r.cssRules, source, label ? [...conditions, label] : conditions, selector, scope);
      }
    }
  };

  const sheets = new Set<CSSStyleSheet>([...document.styleSheets, ...document.adoptedStyleSheets]);
  for (const sheet of sheets) {
    const node = sheet.ownerNode as Element | null;
    if (sheet.disabled || node?.closest?.(`[${SKIP}],[data-skip]`)) continue;
    if (sheet.media.mediaText && !matchMedia(sheet.media.mediaText).matches) continue;
    const name = sheet.href ? new URL(sheet.href).pathname : (node?.getAttribute?.('data-vite-dev-id') ?? '<style>');
    try { walk(sheet.cssRules, name, [], '', null); } catch { blocked++; }
  }

  const all: Element[] = [document.documentElement];
  for (const el of document.body.querySelectorAll('*')) {
    if (all.length >= MAX_ELEMENTS) break;
    if (!el.closest(`[${SKIP}]`)) all.push(el);
  }
  all.splice(1, 0, document.body);

  for (const el of all) {
    if (el.hasAttribute('style')) {
      const { style } = el as HTMLElement;
      const had = el.getAttribute('style')!;
      let wrote = had;
      const from = raws.length;
      styleDecls(style, { elements: [el], state: false, selector: '', conditions: [], source: 'style=""' });
      for (const raw of raws.slice(from)) {
        const set = raw.write;
        raw.write = (v) => {
          const untouched = el.getAttribute('style') === wrote;
          set(v);
          wrote = el.getAttribute('style')!;
          // Back to the original text once every color is back.
          if (untouched && raws.every((o) => o.elements[0] !== el || o.source !== 'style=""' || style.getPropertyValue(o.prop) === o.value)) {
            el.setAttribute('style', had);
            wrote = had;
          }
        };
      }
    }
    for (const attr of ['fill', 'stroke', 'stop-color']) {
      const value = el.getAttribute(attr);
      if (!value || !(el instanceof SVGElement)) continue;
      raws.push({
        prop: attr, value, elements: [el], state: false, selector: '', conditions: [], source: 'svg',
        write: (v) => el.setAttribute(attr, v),
      });
    }
  }

  // A page that never sets a background shows the browser's white. Give that white a handle.
  const root = document.documentElement;
  const clear = (el: Element): boolean => {
    const s = getComputedStyle(el);
    return opaque(parseColor(s.backgroundColor) ?? { l: 0, c: 0, h: 0, alpha: 0 }) < 0.02 && s.backgroundImage === 'none';
  };
  if (clear(root) && clear(document.body)) {
    const dark = getComputedStyle(root).colorScheme.startsWith('dark');
    const value = dark ? '#121212' : '#ffffff';
    const had = root.getAttribute('style');
    raws.push({
      prop: 'background-color', value, elements: [root], state: false, selector: 'html', conditions: [], source: 'browser default',
      write: (v) => {
        if (v !== value) root.style.backgroundColor = v;
        else if (had === null) { root.style.removeProperty('background-color'); if (!root.getAttribute('style')) root.removeAttribute('style'); }
        else root.style.removeProperty('background-color');
      },
    });
  }

  // ---- 2. Name every color ------------------------------------------------------------------

  const bareUse = new Map<string, BareSpace>();
  for (const r of raws) for (const m of r.value.matchAll(BARE_USE)) bareUse.set(m[2]!, m[1]!.toLowerCase() as BareSpace);

  const sources = new Map<string, ColorUse>();
  const byName = new Map<string, { id: string; color: Oklch }[]>();
  const reads = new Map<string, Set<string>>();
  const decls: Decl[] = [];

  for (const raw of raws) {
    const kind: Kind = KINDS.find(([re]) => re.test(raw.prop))![1];
    const isVar = kind === 'var';
    // A variable set only for a theme that is off now (.dark on a light page) is not ours to touch.
    if (isVar && raw.elements.length === 0 && !raw.state) continue;
    const trimmed = raw.value.trim();
    let found = findColors(raw.value, { names: !isVar || /^[a-z]+$/i.test(trimmed) });
    const space = isVar ? bareUse.get(raw.prop) : undefined;
    if (space && found.length === 0) {
      const color = parseBare(trimmed, space);
      const start = raw.value.indexOf(trimmed);
      if (color) found = [{ start, end: start + trimmed.length, text: trimmed, color, bare: space }];
    }
    const vars = [...raw.value.matchAll(VAR)].map((m) => m[1]!);
    const real: Kind = kind === 'bg' && /gradient\(/.test(raw.value) ? 'gradient' : kind;
    const whole = found.length === 1 && found[0]!.start === raw.value.indexOf(trimmed) && found[0]!.text.length === trimmed.length;
    const segments = found.filter((f) => opaque(f.color) > 0).map((f, i): Segment => {
      const hex = toHex(f.color);
      const id = isVar ? `var:${raw.prop}${whole ? '' : '#' + i}|${hex}` : `lit:${hex}|${real}`;
      if (!sources.has(id)) {
        const shadow = real === 'shadow' || (isVar && /shadow/.test(raw.prop));
        sources.set(id, {
          id, color: f.color, buttonArea: 0, backgroundArea: 0, text: 0, border: 0, interactive: 0, onInteractive: 0,
          ...(isVar ? { names: [raw.prop.slice(2)] } : {}), ...(shadow ? { shadow } : {}),
        });
        if (isVar) byName.set(raw.prop, [...(byName.get(raw.prop) ?? []), { id, color: f.color }]);
      }
      return { start: f.start, end: f.end, text: f.text, id, ...(f.bare ? { bare: f.bare } : {}) };
    });
    if (real === 'gradient' && segments.length > 1) {
      for (const s of segments) sources.get(s.id)!.blendsWith = segments.filter((o) => o.id !== s.id).map((o) => o.id);
    }
    if (isVar) for (const v of vars) reads.set(raw.prop, (reads.get(raw.prop) ?? new Set()).add(v));
    if (segments.length || vars.length || !isVar) decls.push({ ...raw, kind: real, segments, vars, important: raw.important ?? false });
  }

  /** A variable and every variable it is built from. */
  const family = (name: string, seen = new Set<string>()): Set<string> => {
    if (seen.has(name)) return seen;
    seen.add(name);
    for (const next of reads.get(name) ?? []) family(next, seen);
    return seen;
  };

  // ---- 3. Who shows which color -------------------------------------------------------------

  const own = new Map<Element, Decl[]>();
  for (const d of decls) {
    if (d.kind === 'var' || d.state) continue;
    for (const el of d.elements) {
      const list = own.get(el);
      if (list) list.push(d);
      else own.set(el, [d]);
    }
  }
  const colorOf = (d: Decl, color: Oklch): string | null => {
    for (const s of d.segments) if (near(sources.get(s.id)!.color, color)) return s.id;
    for (const v of d.vars) {
      for (const name of family(v)) {
        const hit = byName.get(name)?.find((x) => near(x.color, color));
        if (hit) return hit.id;
      }
    }
    return null;
  };
  const CSS_OF = { bg: 'backgroundColor', text: 'color', border: 'borderTopColor' } as const;
  const styles = new Map<Element, CSSStyleDeclaration>();
  const css = (el: Element): CSSStyleDeclaration => {
    let s = styles.get(el);
    if (!s) styles.set(el, (s = getComputedStyle(el)));
    return s;
  };
  const search = (el: Element, kind: Kind, color: Oklch): string | null => {
    for (let at: Element | null = el; at; at = kind === 'text' || kind === 'svg' ? at.parentElement : null) {
      const list = own.get(at);
      if (!list) continue;
      for (let i = list.length - 1; i >= 0; i--) {
        if (list[i]!.kind !== kind) continue;
        const id = colorOf(list[i]!, color);
        if (id) return id;
      }
    }
    return null;
  };
  const lookUp = (el: Element, kind: Kind): string | null => {
    if (kind === 'svg') {
      for (const c of [parseColor(css(el).fill), parseColor(css(el).stroke)]) {
        const id = c && search(el, kind, c);
        if (id) return id;
      }
      return null;
    }
    const color = parseColor(css(el)[CSS_OF[kind as 'bg']]);
    return color && opaque(color) > 0.02 ? search(el, kind, color) : null;
  };
  // Computed styles are live. Answers are kept from now, while the page shows its own colors.
  const known = new Map<string, string | null>();
  let reading = true;
  const owner = (el: Element, kind: Kind): string | null => {
    const key = nodeId(el) + kind;
    let id = known.get(key);
    if (id === undefined && reading) known.set(key, (id = lookUp(el, kind)));
    return id ?? null;
  };

  // Measured on the body: our own bar adds room to scroll below it.
  const pageArea = Math.max(1, root.clientWidth * Math.max(document.body.offsetHeight, innerHeight));
  const counts = new Map<string, number>();
  const groups = new Map<string, Set<string>>();
  const texts = new Map<string, TextGroup>();
  const mixed: MixedText[] = [];
  const areas = new Map<Element, { id: string; area: number; covered: number }>();
  const gradients: Element[] = [];
  const glows: Element[] = [];
  const saturated = (id: string): boolean => sources.get(id)!.color.c >= NEUTRAL_CHROMA;

  /** Remember colored elements that sit in the same place under different siblings. */
  const relate = (el: Element, id: string): void => {
    if (!saturated(id) || el.closest(INTERACTIVE)) return;
    let path = el.localName;
    let at: Element | null = el.parentElement;
    for (let depth = 0; depth < 4 && at && at !== document.body; depth++, at = at.parentElement) {
      const key = `${nodeId(at)}/${path}`;
      groups.set(key, (groups.get(key) ?? new Set()).add(id));
      path = `${at.localName}>${path}`;
    }
  };

  for (const el of all) {
    // Opacity is not asked about: a button still fading in is as much part of the page.
    const box = el === root || el === document.body ? null : el.getBoundingClientRect();
    if (box && (box.width === 0 || box.height === 0 || !(el as HTMLElement).checkVisibility?.({ visibilityProperty: true }))) continue;
    const s = css(el);
    const link = el.closest(INTERACTIVE);
    const tally = (id: string): void => void counts.set(id, (counts.get(id) ?? 0) + 1);

    const bg = owner(el, 'bg');
    if (bg) {
      const u = sources.get(bg)!;
      const area = box ? (box.width * box.height) / pageArea : 1;
      areas.set(el, { id: bg, area, covered: 0 });
      if (opaque(parseColor(s.backgroundColor)!) > 0.98) {
        for (let at = el.parentElement; at; at = at.parentElement) {
          const below = areas.get(at);
          if (below) { below.covered += area; break; }
        }
      }
      if (link === el && saturated(bg)) {
        u.interactive! += 3;
        u.buttonArea = (u.buttonArea ?? 0) + area;
      }
      tally(bg);
      relate(el, bg);
    }
    const ownText = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim());
    if (ownText || el.matches('input,textarea')) {
      const id = owner(el, 'text');
      if (id) {
        const u = sources.get(id)!;
        u.text!++;
        tally(id);
        if (link && saturated(id)) u.interactive!++;
        relate(el, id);
        const behind = layersBehind(el);
        if (!behind.length) {
          const had = pointedAt(el) ? null : paintedContrast(el);
          if (had) mixed.push({ el, id, had });
        } else {
          const key = JSON.stringify([id, behind]);
          const g = texts.get(key) ?? { text: id, behind, elements: [] };
          g.elements.push(el);
          texts.set(key, g);
        }
        const on = link && owner(link, 'bg');
        if (on && saturated(on)) u.onInteractive!++;
      }
    }
    if (parseFloat(s.borderTopWidth) > 0 || parseFloat(s.borderBottomWidth) > 0) {
      const id = owner(el, 'border');
      if (id) { sources.get(id)!.border!++; tally(id); }
    }
    if (el instanceof SVGElement && el.localName !== 'svg') {
      const id = owner(el, 'svg');
      if (id) { sources.get(id)!.text! += 0.2; tally(id); relate(el, id); }
    }
    if (/gradient\(/.test(s.backgroundImage) && !s.backgroundImage.includes('url(')) {
      const stops = findColors(s.backgroundImage);
      if (stops.length > 1 && stops.every((c) => opaque(c.color) > 0.9) && stops.some((c) => deltaE(c.color, stops[0]!.color) > 0.04)) {
        gradients.push(el);
        // Stops that come from variables (Tailwind) are only visible together here.
        const shown = [...sources.values()].filter((u) => stops.some((c) => near(c.color, u.color)));
        for (const u of shown) if (u.color.c > NEUTRAL_CHROMA) u.blendsWith = [...(u.blendsWith ?? []), ...shown.filter((o) => o !== u).map((o) => o.id)];
      }
    }
    // Cards that each carry their own gradient are identities too, like colored dots in a table.
    if (/gradient\(/.test(s.backgroundImage)) {
      for (const d of own.get(el) ?? []) if (d.kind === 'gradient') for (const x of d.segments) relate(el, x.id);
    }
    if (hasGlow(s)) glows.push(el);
  }

  /** Layers behind an element's text. One list per gradient stop, none when it is a picture. */
  function layersBehind(el: Element): Layer[][] {
    const layers: Layer[] = [];
    for (let at: Element | null = el; at; at = at.parentElement) {
      const s = css(at);
      if (s.backgroundImage !== 'none') {
        const stops = new Set(own.get(at)?.filter((d) => d.kind === 'gradient').flatMap((d) => [
          ...d.segments.map((x) => x.id),
          ...d.vars.flatMap((v) => [...family(v)]).flatMap((n) => byName.get(n) ?? []).map((x) => x.id),
        ]));
        return stops.size && !s.backgroundImage.includes('url(') ? [...stops].map((id) => [...layers, { id }]) : [];
      }
      const c = parseColor(s.backgroundColor);
      if (!c || opaque(c) < 0.02) continue;
      const id = owner(at, 'bg');
      if (!id) return [];
      layers.push(opaque(c) < 0.99 ? { id, alpha: opaque(c) } : { id });
      if (opaque(c) >= 0.99) return [layers];
    }
    return layers.length ? [layers] : [];
  }

  // A background fully hidden behind another one (body behind a full-page <main>) is not on screen.
  for (const { id, area, covered } of areas.values()) {
    if (covered < area * 0.97) sources.get(id)!.backgroundArea! += area;
  }

  for (const [key, ids] of groups) {
    const free = [...ids].filter((id) => !sources.get(id)!.interactive);
    if (free.length >= 3) for (const id of free) sources.get(id)!.siblingGroup ??= key;
  }

  // Hover colors take after what the same element shows at rest.
  for (const d of decls) {
    if (!d.state || !d.elements.length) continue;
    const kind = d.kind === 'gradient' ? 'bg' : d.kind;
    if (kind !== 'bg' && kind !== 'text' && kind !== 'border') continue;
    const base = owner(d.elements[0]!, kind);
    const ids = [...d.segments.map((x) => x.id), ...d.vars.flatMap((v) => byName.get(v) ?? []).map((x) => x.id)];
    for (const id of ids) if (base && base !== id && !counts.has(id)) sources.get(id)!.like ??= base;
  }

  reading = false;
  return {
    uses: [...sources.values()], decls, texts: [...texts.values()], mixed, blocked, gradients, glows, owner,
    count: (id) => counts.get(id) ?? 0,
  };
}

/** Under the pointer a thing may show its hover color for a moment. That says nothing about it. */
export const pointedAt = (el: Element): boolean => el.matches(':hover') || !!el.closest(INTERACTIVE)?.matches(':hover');

export interface MixedText { el: Element; id: string; had: number }

/** What is really painted behind an element, as one color. Null for a picture or a gradient. */
export function paintedBehind(el: Element): Oklch | null {
  const layers: Oklch[] = [];
  for (let at: Element | null = el; at; at = at.parentElement) {
    const s = getComputedStyle(at);
    if (s.backgroundImage !== 'none') return null;
    const c = parseColor(s.backgroundColor);
    if (!c || opaque(c) < 0.004) continue;
    layers.push(c);
    if (opaque(c) > 0.99) break;
  }
  return layers.reduceRight<Oklch>((under, c) => flatten(c, under), { l: 1, c: 0, h: 0 });
}
export function paintedContrast(el: Element): number | null {
  const bg = paintedBehind(el);
  const c = bg && parseColor(getComputedStyle(el).color);
  return c ? contrast(flatten(c, bg), bg) : null;
}

/** A blurred, colored shadow. Focus rings (no blur) and gray shadows do not count. */
export function hasGlow(s: CSSStyleDeclaration): boolean {
  for (const value of [s.boxShadow, s.textShadow, s.filter]) {
    if (!value || value === 'none') continue;
    for (const part of value.split(/,(?![^(]*\))/)) {
      const color = findColors(part)[0]?.color;
      const blur = parseFloat((part.replace(/[a-z-]+\([^()]*\)/g, ' ').match(/-?[\d.]+px/g) ?? [])[2] ?? '0');
      if (color && color.c > 0.06 && opaque(color) > 0.08 && blur >= 6) return true;
    }
  }
  return false;
}
