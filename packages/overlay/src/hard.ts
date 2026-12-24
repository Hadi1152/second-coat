/** Every text on the page that is hard to read, and the smallest color change that helps it. */
import { contrast, ensureContrast, findColors, flatten, parseColor, readableOn, toGamut, toHex, type Oklch, type Palette } from '@secondcoat/core';
import { selectorFor, type SavedEdits, type Target } from './target.js';

interface Text {
  el: Element;
  color: Oklch;
  /** Every color it may stand on: one, or the stops of a gradient. */
  behind: Oklch[];
  need: number;
  ratio: number;
}
export interface Scan {
  texts: Text[];
  hard: Text[];
  /** Low contrast by the numbers, but on a picture, where numbers say nothing. */
  unsure: Element[];
}

const SKIP = '[data-secondcoat],[aria-hidden=true],:disabled,[aria-disabled=true],noscript,script,style,option';
const WHITE: Oklch = { l: 1, c: 0, h: 0 };
const MOST = 5000;
/** Rounding, and colors written with two digits. Nobody sees this difference. */
const SLACK = 0.05;
/** A hair under the rule is not hard to read, and not worth a message. */
const NEARLY = 0.2;

const ownText = (el: Element): boolean => [...el.childNodes].some((n) => n.nodeType === 3 && /[\p{L}\p{N}]/u.test(n.textContent!));
const over = (tops: Oklch[], under: Oklch[]): Oklch[] => {
  const out = new Map<string, Oklch>();
  for (const t of tops) for (const u of under) { const c = flatten(t, u); out.set(toHex(c), c); }
  return [...out.values()].slice(0, 12);
};
const worst = (c: Oklch, behind: readonly Oklch[]): number => Math.min(...behind.map((b) => contrast(flatten(c, b), b)));
const best = (c: Oklch, behind: readonly Oklch[]): number => Math.max(...behind.map((b) => contrast(flatten(c, b), b)));

export function scan(): Scan {
  const all: Element[] = [document.body];
  for (const el of document.body.querySelectorAll('*')) {
    if (all.length >= MOST) break;
    if (!el.closest(SKIP)) all.push(el);
  }
  const paint = (s: CSSStyleDeclaration): { colors: Oklch[]; picture: boolean } => {
    const c = parseColor(s.backgroundColor);
    const flat = c && (c.alpha ?? 1) > 0.02 ? [c] : [];
    if (s.backgroundImage === 'none' || s.backgroundClip === 'text') return { colors: flat, picture: false };
    if (/url\(|image-set\(/.test(s.backgroundImage)) return { colors: flat, picture: true };
    const stops = findColors(s.backgroundImage).map((x) => x.color);
    return { colors: flat.length ? over(stops, flat) : stops, picture: false };
  };

  // Null: a picture. Each element asks its parent, so every one is worked out once.
  const known = new Map<Element, Oklch[] | null>();
  const root = document.documentElement;
  const behind = (el: Element | null): Oklch[] | null => {
    if (!el) return [getComputedStyle(root).colorScheme.startsWith('dark') ? { l: 0.18, c: 0, h: 0 } : WHITE];
    const had = known.get(el);
    if (had !== undefined) return had;
    const { colors, picture } = paint(getComputedStyle(el));
    const solid = colors.length > 0 && colors.every((c) => (c.alpha ?? 1) > 0.98);
    const under = picture ? null : solid ? [WHITE] : behind(el.parentElement);
    const out = under && (colors.length ? over(colors, under) : under);
    known.set(el, out);
    return out;
  };

  // Things laid over or under others by position. The element tree does not say what is behind a text then.
  const covers: { el: Element; box: DOMRect; colors: Oklch[]; picture: boolean; placed: boolean; part: boolean }[] = [];
  const cover = (el: Element, box: DOMRect, s: CSSStyleDeclaration, part = false): void => {
    const p = paint(s);
    const picture = p.picture || (!part && el.matches('img,video,canvas,iframe'));
    if (picture || p.colors.length) covers.push({ el, box, colors: p.colors, picture, part, placed: part || s.position === 'absolute' || s.position === 'fixed' });
  };
  const size = innerWidth * innerHeight;
  const seen: { el: Element; s: CSSStyleDeclaration; box: DOMRect }[] = [];
  for (const el of all) {
    const s = getComputedStyle(el);
    const box = el.getBoundingClientRect();
    if (s.display !== 'contents' && (box.width < 2 || box.height < 2)) continue;
    if (s.visibility !== 'visible') continue;
    const big = box.width * box.height > size * 0.5;
    if (el.matches('img,video,canvas,iframe') || s.position === 'absolute' || (s.position === 'fixed' && big)) cover(el, box, s);
    for (const part of ['::before', '::after']) {
      const p = getComputedStyle(el, part);
      if (p.content === 'none' || p.content === 'normal' || p.display === 'none' || (p.position !== 'absolute' && p.position !== 'fixed')) continue;
      // A line under a link or a dot beside it is not a background.
      if (parseFloat(p.width) > box.width * 0.5 && parseFloat(p.height) > box.height * 0.5) cover(el, box, p, true);
    }
    if (ownText(el) && !(el instanceof SVGElement) && (el as HTMLElement).checkVisibility?.({ opacityProperty: true, visibilityProperty: true })) seen.push({ el, s, box });
  }

  const out: Scan = { texts: [], hard: [], unsure: [] };
  for (const { el, s, box } of seen) {
    const color = parseColor(s.webkitTextFillColor && s.webkitTextFillColor !== s.color ? s.webkitTextFillColor : s.color);
    if (!color || (color.alpha ?? 1) < 0.05) continue; // painted by its background, or not meant to be seen
    const px = parseFloat(s.fontSize);
    const need = px >= 24 || (px >= 18.66 && Number(s.fontWeight) >= 700) ? 3 : 4.5;
    let bg = behind(el);
    let picture = bg === null;
    bg ??= [WHITE];
    const x = box.left + box.width / 2;
    const y = box.top + box.height / 2;
    const extra: Oklch[] = [];
    for (const c of covers) {
      if (!c.part && c.el.contains(el)) continue; // counted by the walk up the tree
      if (c.el !== el && el.contains(c.el) && !c.placed) continue; // an icon beside the words
      if (x < c.box.left || x > c.box.right || y < c.box.top || y > c.box.bottom) continue;
      if (c.picture) picture = true;
      else extra.push(...over(c.colors, bg));
    }
    const ratio = worst(color, bg);
    const text: Text = { el, color, behind: extra.length ? [...bg, ...extra].slice(0, 16) : bg, need, ratio };
    out.texts.push(text);
    if (ratio >= need - NEARLY) continue;
    if (picture) out.unsure.push(el);
    // What lies on top may be exactly what makes it readable.
    else if (extra.length && best(color, extra) >= need - NEARLY) continue;
    else out.hard.push(text);
  }
  return out;
}

/** Texts that share a color, a background and a way out. */
export interface Fix {
  from: Oklch;
  to: Oklch;
  on: Oklch;
  els: Element[];
  /** The shared color to change, or null to change only these elements. */
  id: string | null;
}

export function fixesFor({ texts, hard }: Scan, target: Target): Fix[] {
  const by = new Map<string, { id: string | null; list: Text[] }>();
  const ids = new Map<Element, string | null>();
  const idOf = (el: Element): string | null => {
    if (!ids.has(el)) ids.set(el, target.textColor(el));
    return ids.get(el)!;
  };
  for (const t of hard) {
    const id = (t.color.alpha ?? 1) > 0.99 ? idOf(t.el) : null;
    const key = id ?? `${toHex(t.color)} on ${toHex(t.behind[0]!)} ${t.need}`;
    const g = by.get(key) ?? { id, list: [] };
    g.list.push(t);
    by.set(key, g);
  }
  const out: Fix[] = [];
  const single = (list: Text[]): void => {
    const near = new Map<string, Text[]>();
    for (const t of list) { const k = toHex(t.behind[0]!) + t.need; near.set(k, [...(near.get(k) ?? []), t]); }
    for (const some of near.values()) {
      const t = some[0]!;
      const solid = { ...flatten(t.color, t.behind[0]!), alpha: 1 };
      const to = { ...toGamut(readableOn(solid, some.flatMap((x) => x.behind).slice(0, 40), t.need)), alpha: 1 };
      if (worst(to, t.behind) > t.ratio + 0.2) out.push({ from: solid, to, on: t.behind[0]!, els: some.map((x) => x.el), id: null });
    }
  };
  for (const { id, list } of by.values()) {
    if (id !== null) {
      // One change of the shared color, when it leaves every other text in that color at least as readable.
      const mates = texts.filter((t) => toHex(t.color) === toHex(list[0]!.color) && idOf(t.el) === id);
      const to = ensureContrast({ ...list[0]!.color, alpha: 1 }, list.flatMap((t) => t.behind), list.flatMap((t) => t.behind.map(() => t.need)));
      const fine = mates.every((t) => worst(to, t.behind) >= Math.min(t.need, t.ratio) - SLACK) && list.every((t) => worst(to, t.behind) >= t.need - SLACK);
      if (fine && Math.abs(to.l - list[0]!.color.l) < 0.35) { out.push({ from: list[0]!.color, to: { ...to, alpha: 1 }, on: list[0]!.behind[0]!, els: list.map((t) => t.el), id }); continue; }
    }
    single(list);
  }
  return out.sort((a, b) => b.els.length - a.els.length);
}

/**
 * The page with these fixes on it. Afterwards everything is measured again: a color that helped one
 * text and hurt another is put right on that one.
 */
export function applyFixes(target: Target, base: Palette | null, before: SavedEdits, fixes: readonly Fix[], left: ReadonlySet<Element>): SavedEdits {
  const shared = new Map(before.shared.map((e) => [e[0], e] as const));
  const local = new Map(before.local.map((e) => [`${e[1]} ${e[0]}`, e] as const));
  const set = (el: Element, c: Oklch): void => { const s = selectorFor(el); local.set(`text ${s}`, [s, 'text', toHex(c), false]); };
  for (const f of fixes) {
    if (f.id !== null) shared.set(f.id, [f.id, toHex(f.to)]);
    else for (const el of f.els) set(el, f.to);
  }
  const edits = (): SavedEdits => ({ shared: [...shared.values()], local: [...local.values()] });
  const show = (): void => { target.loadEdits(edits()); target.apply(base); };
  show();
  for (let round = 0; round < 3; round++) {
    const wrong = scan().hard.filter((t) => !left.has(t.el));
    let changed = false;
    for (const t of wrong) {
      const to = { ...toGamut(readableOn({ ...flatten(t.color, t.behind[0]!), alpha: 1 }, t.behind, t.need)), alpha: 1 };
      if (worst(to, t.behind) <= t.ratio + 0.2) continue; // nothing readable exists there
      set(t.el, to);
      changed = true;
    }
    if (!changed) break;
    show();
  }
  return edits();
}
