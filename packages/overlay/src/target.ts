import {
  contrast, deltaE, findColors, flatten, parseColor, readableOn, repairPalette, toHex,
  type Mode, type Oklch, type Palette, type Role, type SlotKind,
} from '@secondcoat/core';

export interface Decor {
  gradients: boolean;
  glow: boolean;
}

/** One paintable part of an element: its background, text, border... */
export interface Slot {
  kind: SlotKind;
  /** The element that really carries the color. For a background it can be an ancestor. */
  owner: Element;
  /** What "only here" colors. For a background: the section that was clicked, not the whole page. */
  here: Element;
  color: Oklch;
  /** Shared color behind it. Null when only this element can be changed. */
  id: string | null;
  /** The job of the shared color. Null when it has none we know of. */
  role: Role | null;
  /** How many elements on the page use the shared color. */
  count: number;
  /** What it has to stay readable against, and by how much. */
  against: Oklch[];
  ratio: number;
}

export interface SavedEdits {
  shared: [id: string, hex: string, kind?: SlotKind][];
  /** `flat`: a gradient lies on top and has to go for the color to show. */
  local: [selector: string, kind: SlotKind, hex: string, flat?: boolean][];
}

/** Whatever gets recolored. The session does not care whether it is a demo or a real site. */
export interface Target {
  readonly original: Palette;
  readonly mode: Mode;
  /** False on real sites: turning a light site dark takes more than colors. */
  readonly canSwitchMode: boolean;
  /** Decoration the site already has. Only these are asked about. */
  readonly decor: Decor;
  /** Null means the site's own colors. Edits made by hand are applied on top either way. */
  apply(palette: Palette | null): void;
  /** Back to exactly how it was, edits and decoration included. */
  restore(): void;
  setDecor(decor: Decor): void;
  /** The palette as it looks with the edits. */
  effective(palette: Palette | null): Palette;

  inspect(element: Element): Slot[];
  /** The shared color of an element's text, when changing it changes nothing but text. */
  textColor(element: Element): string | null;
  /** The job of a shared color, by its id. */
  roleOf(id: string): Role | null;
  /** Change a slot everywhere its color is used, or on this element only. Null undoes it. */
  edit(slot: Slot, color: Oklch | null, everywhere: boolean): void;
  readonly editCount: number;
  saveEdits(): SavedEdits;
  loadEdits(edits: SavedEdits): void;
}

export const PROPERTY: Record<SlotKind, string> = {
  background: 'background-color', text: 'color', border: 'border-color', fill: 'fill', stroke: 'stroke',
};

/**
 * Stop transitions for a moment, so a fade never blurs the judgement. Animations are left
 * alone: switching them off and on would replay every entrance effect and hide the page.
 */
export function withoutMotion(root: HTMLElement, change: () => void): void {
  const style = document.createElement('style');
  style.textContent = '*,*::before,*::after{transition:none!important}';
  style.dataset['skip'] = '';
  document.head.append(style);
  change();
  void root.offsetHeight; // apply styles now, while motion is off
  style.remove();
}

/** Inline styles that can all be taken back at once. */
export class InlineStyles {
  private readonly undo: (() => void)[] = [];

  set(el: Element, prop: string, value: string): void {
    const { style } = el as HTMLElement;
    if (!style) return;
    const had = el.getAttribute('style');
    const old = [style.getPropertyValue(prop), style.getPropertyPriority(prop)] as const;
    style.setProperty(prop, value, 'important');
    const wrote = el.getAttribute('style');
    this.undo.push(() => {
      // Untouched since: put the attribute back letter for letter. Otherwise only our property.
      if (el.getAttribute('style') === wrote) {
        if (had === null) el.removeAttribute('style');
        else el.setAttribute('style', had);
      } else if (old[0]) style.setProperty(prop, old[0], old[1]);
      else style.removeProperty(prop);
      if (had === null && el.getAttribute('style') === '') el.removeAttribute('style');
    });
  }

  clear(): void {
    while (this.undo.length) this.undo.pop()!();
  }
}

/** A selector that finds exactly this element, as short as is reasonable. */
export function selectorFor(el: Element): string {
  const parts: string[] = [];
  for (let at: Element | null = el; at && at !== document.documentElement; at = at.parentElement) {
    if (at.id && document.querySelectorAll(`#${CSS.escape(at.id)}`).length === 1) {
      parts.unshift(`#${CSS.escape(at.id)}`);
      break;
    }
    const tag = at.localName;
    const twins = [...(at.parentElement?.children ?? [])].filter((s) => s.localName === tag);
    parts.unshift(twins.length > 1 ? `${tag}:nth-of-type(${twins.indexOf(at) + 1})` : tag);
    if (tag === 'body') break;
  }
  return parts.join(' > ');
}

/** The solid color painted behind an element's text. Null when it is an image or a gradient. */
export function solidBehind(el: Element): { owner: Element; color: Oklch } | null {
  for (let at: Element | null = el; at; at = at.parentElement) {
    const s = getComputedStyle(at);
    const c = parseColor(s.backgroundColor);
    if (s.backgroundImage !== 'none' && s.backgroundClip !== 'text') return null;
    if (c && (c.alpha ?? 1) > 0.98) return { owner: at, color: c };
  }
  return { owner: document.documentElement, color: { l: 1, c: 0, h: 0 } };
}

const gradientOn = (el: Element): boolean => {
  const s = getComputedStyle(el);
  return s.backgroundImage.includes('gradient(') && !s.backgroundImage.includes('url(') && !/text/.test(s.backgroundClip);
};
/** One color that stands for a gradient: the middle of its stops, on top of what is behind it. */
function middleOf(el: Element): Oklch | null {
  const stops = findColors(getComputedStyle(el).backgroundImage).map((c) => c.color);
  if (!stops.length) return null;
  const under = parseColor(getComputedStyle(el).backgroundColor);
  const ground = under && (under.alpha ?? 1) > 0.98 ? under : (el.parentElement && solidBehind(el.parentElement)?.color) || { l: 1, c: 0, h: 0 };
  return flatten({ ...stops[Math.floor(stops.length / 2)]! }, ground);
}

const SECTIONS = 'section,header,footer,nav,aside,article,main > div,body > div';
/** The part of the page someone means when they click an empty spot of it. */
function sectionOf(el: Element, painted: Element): Element {
  if (el === painted) return el;
  const block = el.closest(SECTIONS);
  return block && painted !== block && painted.contains(block) ? block : el;
}

const ownText = (el: Element): boolean =>
  [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim() !== '');

/** Texts sitting directly on this element's background, up to a sensible number. */
export function textsOn(owner: Element): { el: Element; color: Oklch }[] {
  const out: { el: Element; color: Oklch }[] = [];
  for (const el of [owner, ...owner.querySelectorAll('*')]) {
    if (out.length >= 60) break;
    if (!ownText(el) || !(el as HTMLElement).checkVisibility?.()) continue;
    if (solidBehind(el)?.owner !== owner) continue;
    const color = parseColor(getComputedStyle(el).color);
    if (color) out.push({ el, color });
  }
  return out;
}

const SHAPES = 'path,circle,ellipse,rect,line,polygon,polyline,text,g,svg,use';

/** What can be changed on an element. The callback says which shared color a slot belongs to. */
export function readSlots(
  element: Element,
  shared: (owner: Element, kind: SlotKind, color: Oklch) => { id: string; count: number; role: Role | null } | null,
): Slot[] {
  const slots: Slot[] = [];
  const add = (kind: SlotKind, owner: Element, css: string, against: Oklch[], ratio: number, here = owner): void => {
    const color = parseColor(css);
    if (!color || (color.alpha ?? 1) < 0.05) return;
    const from = shared(owner, kind, color);
    slots.push({ kind, owner, here, color, id: from?.id ?? null, role: from?.role ?? null, count: from?.count ?? 1, against, ratio });
  };
  const s = getComputedStyle(element);
  const behind = solidBehind(element);

  if (element.matches(SHAPES) && element.closest('svg')) {
    const under = solidBehind(element.closest('svg')!)?.color;
    if (s.fill !== 'none') add('fill', element, s.fill, under ? [under] : [], 1);
    if (s.stroke !== 'none') add('stroke', element, s.stroke, under ? [under] : [], 1);
  }
  if (behind) {
    const texts = textsOn(behind.owner).map((t) => t.color).filter((c, i, all) => all.findIndex((d) => deltaE(c, d) < 0.01) === i);
    add('background', behind.owner, `oklch(${behind.color.l} ${behind.color.c} ${behind.color.h})`, texts, 4.5, sectionOf(element, behind.owner));
  } else {
    // A gradient hides the color. It can still be painted over, on this element only.
    let at: Element | null = element;
    while (at && getComputedStyle(at).backgroundImage === 'none') at = at.parentElement;
    const middle = at && gradientOn(at) ? middleOf(at) : null;
    if (at && middle) {
      slots.push({ kind: 'background', owner: at, here: at, color: middle, id: null, role: null, count: 1, against: [], ratio: 4.5 });
    }
  }
  if (ownText(element) || element.matches('input,textarea,select')) {
    add('text', element, s.color, behind ? [behind.color] : [], 4.5);
  }
  if (parseFloat(s.borderTopWidth) > 0 && s.borderTopStyle !== 'none') {
    add('border', element, s.borderTopColor, behind ? [behind.color] : [], 1);
  }
  // What was clicked comes first: text on text, background on an empty area.
  return slots.sort((a, b) => Number(b.owner === element) - Number(a.owner === element));
}

/** Colors set on single elements, and the text on them kept readable. */
export class LocalEdits {
  private list: { el: Element; selector: string; kind: SlotKind; color: Oklch; flat: boolean }[] = [];

  get count(): number { return this.list.length; }

  set(el: Element, kind: SlotKind, color: Oklch | null): void {
    const old = this.list.find((e) => e.el === el && e.kind === kind);
    this.list = this.list.filter((e) => e !== old);
    if (color) this.list.push({ el, selector: selectorFor(el), kind, color, flat: old?.flat ?? (kind === 'background' && gradientOn(el)) });
  }
  get(el: Element, kind: SlotKind): Oklch | undefined {
    return this.list.find((e) => e.el === el && e.kind === kind)?.color;
  }
  paint(styles: InlineStyles): void {
    for (const e of this.list) {
      // The page may have rebuilt the element since.
      if (!e.el.isConnected) e.el = document.querySelector(e.selector) ?? e.el;
      styles.set(e.el, PROPERTY[e.kind], toHex(e.color));
      if (e.flat) styles.set(e.el, 'background-image', 'none');
    }
    for (const e of this.list) {
      if (e.kind !== 'background') continue;
      for (const t of textsOn(e.el)) {
        if (this.get(t.el, 'text') || contrast(t.color, e.color) >= 4.5) continue;
        styles.set(t.el, 'color', toHex(readableOn(t.color, e.color)));
      }
    }
  }
  clear(): void { this.list = []; }
  save(): SavedEdits['local'] { return this.list.map((e) => [e.selector, e.kind, toHex(e.color), e.flat]); }
  load(list: SavedEdits['local']): void {
    this.list = list.flatMap(([selector, kind, hex, flat = false]) => {
      const el = document.querySelector(selector);
      const color = parseColor(hex);
      return el && color ? [{ el, selector, kind, color, flat }] : [];
    });
  }
}

const kebab = (s: string): string => s.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase()).replace(/(\d)/, '-$1');

/** A target whose colors all come from role variables (--ground, --accent-ink, ...). */
export function varsTarget(
  root: HTMLElement,
  options: { original: Palette; mode: Mode; decor?: Partial<Decor> },
): Target {
  const { original, mode } = options;
  const decor: Decor = { gradients: false, glow: false, ...options.decor };
  const inline = new InlineStyles();
  const local = new LocalEdits();
  const shared = new Map<keyof Palette, Oklch>();
  let current: Palette | null = null;

  const paint = (p: Palette): void => {
    for (const [role, color] of Object.entries(p)) root.style.setProperty('--' + kebab(role), toHex(color));
  };
  const decorate = (d: Decor): void => {
    root.toggleAttribute('data-gradients', d.gradients);
    root.toggleAttribute('data-glow', d.glow);
  };
  const effective = (p: Palette | null): Palette => {
    const base = p ?? original;
    if (shared.size === 0) return base;
    return repairPalette({ ...base, ...Object.fromEntries(shared) }, new Set(shared.keys()));
  };
  const apply = (p: Palette | null): void => {
    current = p;
    withoutMotion(root, () => {
      inline.clear();
      paint(effective(p));
      local.paint(inline);
    });
  };

  const target: Target = {
    original, mode, decor, canSwitchMode: true, effective, apply,
    setDecor: (d) => withoutMotion(root, () => decorate(d)),
    restore: () => withoutMotion(root, () => {
      inline.clear();
      paint(original);
      decorate(decor);
    }),
    roleOf: (id) => id as Role,
    textColor(element) {
      const color = parseColor(getComputedStyle(element).color);
      const now = effective(current);
      return (['ink', 'muted'] as const).find((r) => color && toHex(now[r]) === toHex(color)) ?? null;
    },
    inspect(element) {
      if (!root.contains(element)) return [];
      const now = Object.entries(effective(current)) as [keyof Palette, Oklch][];
      const prefer: Partial<Record<SlotKind, (keyof Palette)[]>> = {
        background: ['ground', 'surface', 'accent', 'accent2'], text: ['ink', 'muted', 'accent', 'accentInk'], border: ['line', 'muted'],
      };
      return readSlots(element, (owner, kind, color) => {
        if (local.get(owner, kind)) return null;
        const hits = now.filter(([, c]) => toHex(c) === toHex(color)).map(([r]) => r);
        const id = prefer[kind]?.find((r) => hits.includes(r)) ?? hits[0];
        if (!id) return null;
        const css = kind === 'background' ? 'backgroundColor' : kind === 'text' ? 'color' : kind === 'border' ? 'borderTopColor' : kind;
        const want = getComputedStyle(owner)[css as 'color'];
        const count = [root, ...root.querySelectorAll('*')].filter((e) => {
          const s = getComputedStyle(e);
          return s[css as 'color'] === want && (kind !== 'border' || parseFloat(s.borderTopWidth) > 0) && (kind !== 'text' || ownText(e));
        }).length;
        return { id, role: id, count: Math.max(1, count) };
      });
    },
    edit(slot, color, everywhere) {
      if (everywhere && slot.id) {
        if (color) shared.set(slot.id as keyof Palette, color);
        else shared.delete(slot.id as keyof Palette);
      } else local.set(slot.here, slot.kind, color);
      apply(current);
    },
    get editCount() { return shared.size + local.count; },
    saveEdits: () => ({ shared: [...shared].map(([id, c]) => [id, toHex(c)]), local: local.save() }),
    loadEdits(e) {
      shared.clear();
      for (const [id, hex] of e.shared) shared.set(id as keyof Palette, parseColor(hex)!);
      local.load(e.local);
    },
  };
  target.restore();
  return target;
}
