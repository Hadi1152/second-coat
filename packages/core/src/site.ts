/** From the colors of a real page to the colors of the same page in a new palette. */
import { clamp, contrast, ensureContrast, hueDelta, toGamut, type Oklch } from './color.js';
import { flatten } from './css-color.js';
import { keepContrast, toPalette, type Mode, type Palette } from './palette.js';
import { recolor } from './recolor.js';
import { classify, NEUTRAL_CHROMA, type ColorUse, type Role, type RoleGuess } from './roles.js';

/** One piece of text on screen and what is painted behind it. */
export interface TextOn {
  text: string;
  /** Layers from the nearest one down. More than one list when it sits on a gradient: one per stop. */
  behind: readonly (readonly Layer[])[];
}

export interface Layer {
  id: string;
  /** Set when the page paints that color more transparent than it is written. */
  alpha?: number;
}

export interface SiteReading {
  mode: Mode;
  roles: Map<string, RoleGuess>;
  /** The page's own colors, arranged by role. */
  palette: Palette;
}

/** Decide roles, then pick the most used color of each role as its anchor. */
export function readSite(uses: readonly ColorUse[]): SiteReading {
  const roles = classify(uses);
  const weight = (u: ColorUse): number =>
    (u.buttonArea ?? 0) * 1e5 + (u.backgroundArea ?? 0) * 1000 + (u.interactive ?? 0) * 10 + (u.text ?? 0) + (u.border ?? 0) + (u.onInteractive ?? 0);
  const colored = (role: Role): boolean => role === 'accent' || role === 'accent2';
  const best = (role: Role): Oklch | undefined =>
    uses
      .filter((u) => roles.get(u.id)?.role === role && (!colored(role) || u.color.c >= NEUTRAL_CHROMA) && (u.color.alpha ?? 1) > 0.9 && weight(u) > 0)
      .sort((a, b) => weight(b) - weight(a))[0]?.color;

  const ground = best('ground') ?? { l: 1, c: 0, h: 0 };
  const mode: Mode = ground.l > 0.55 ? 'light' : 'dark';
  // Roles the page does not have are filled from a plain palette built around its own accent.
  const accent = best('accent');
  const plain = toPalette(
    { hue: 0.72, chroma: 0.6, lightness: 0.5, warmth: 0.5, ground: mode === 'light' ? 0.2 : 0.6, second: 0 },
    mode,
    accent ? { accent } : undefined,
  );
  const palette = { ...plain };
  for (const role of Object.keys(plain) as (keyof Palette)[]) {
    const own = best(role);
    if (own) palette[role] = own;
  }
  // The second color is the one furthest from the first in the brand family, not a paler first.
  const kin = uses.filter((u) => ['accent', 'accent2'].includes(roles.get(u.id)?.role ?? '')
    && u.color.c >= 0.06 && u.color.l > 0.4 && (u.color.alpha ?? 1) > 0.9);
  const off = (c: Oklch): number => Math.abs(hueDelta(palette.accent.h, c.h));
  const second = kin.sort((a, b) => off(b.color) - off(a.color))[0]?.color;
  palette.accent2 = second && off(second) > 20 ? second : palette.accent;
  return { mode, roles, palette };
}

export interface MapInput {
  uses: readonly ColorUse[];
  reading: SiteReading;
  texts: readonly TextOn[];
  /** Null keeps the page's own colors, which leaves only the edits. */
  target: Palette | null;
  /** Colors the user set by hand, by color id. */
  edits?: ReadonlyMap<string, Oklch>;
  /** Those of them that were set on a background. Text elsewhere in the same color still has to be readable. */
  painted?: ReadonlySet<string>;
}

export interface MapOutput {
  colors: Map<string, Oklch>;
  /** Text that needs its own color because its shared one cannot work here. Index into `texts`. */
  exceptions: Map<number, Oklch>;
}

const READABLE = 4.5;
const FIXED_ROLES: readonly (Role | null | undefined)[] = ['ground', 'surface'];

export function mapSite({ uses, reading, texts, target, edits = new Map(), painted = new Set() }: MapInput): MapOutput {
  const before = new Map(uses.map((u) => [u.id, u.color]));
  const colors = new Map(before);
  const { roles, palette: source, mode } = reading;

  if (target) {
    for (const u of uses) {
      const role = roles.get(u.id)?.role;
      // Colors that tell things apart are identities. They stay as they are.
      if (role && role !== 'data') colors.set(u.id, recolor(u.color, role, source, target));
    }
  }
  for (const [id, c] of edits) if (colors.has(id)) colors.set(id, toGamut({ ...c, ...alphaOf(before.get(id)!) }));
  // The hover shade of a hand-colored button follows it, as far from it as it was before.
  for (const u of uses) {
    const to = u.like === undefined || edits.has(u.id) ? undefined : edits.get(u.like);
    const from = to && before.get(u.like!);
    if (!to || !from) continue;
    const c = from.c > 0.012 ? to.c * Math.min(1.35, u.color.c / from.c) : to.c;
    colors.set(u.id, toGamut({ ...u.color, l: clamp(to.l + clamp(u.color.l - from.l, -0.12, 0.12)), c, h: to.h }));
  }

  // Contrast. Only text whose own color or background moved is looked at.
  const behind = (layers: readonly Layer[], from: Map<string, Oklch>): Oklch =>
    layers.reduceRight<Oklch>((under, { id, alpha }) => {
      const c = from.get(id) ?? under;
      return flatten(alpha === undefined ? c : { ...c, alpha }, under);
    }, { l: mode === 'light' ? 1 : 0, c: 0, h: 0 });
  const same = (id: string): boolean => colors.get(id) === before.get(id);
  // On the other side of light and dark, a strong color is a dark one. Asking a brand color for the
  // 11:1 it had there would turn it black here. Text people read still gets a clear 7.
  const crossed = target !== null && (target.ground.l > 0.55) !== (source.ground.l > 0.55);
  const checks = texts.map((t, index) => {
    const role = roles.get(t.text)?.role;
    const enough = !crossed ? Infinity : role === 'accent' || role === 'accent2' ? 4.5 : role === 'muted' ? 5 : 7;
    const need = t.behind.map((layers) => {
      const bg = behind(layers, before);
      return Math.min(enough, keepContrast(contrast(flatten(before.get(t.text)!, bg), bg)));
    });
    return {
      index, id: t.text,
      moved: !same(t.text) || t.behind.some((layers) => layers.some((layer) => !same(layer.id))),
      behind: t.behind,
      need,
    };
  }).filter((c) => c.moved && before.has(c.id));

  const exceptions = new Map<number, Oklch>();
  for (const id of new Set(checks.map((c) => c.id))) {
    if (edits.has(id) && !painted.has(id)) continue; // the user's own choice is never changed behind their back
    const mine = checks.filter((c) => c.id === id);
    const now = colors.get(id)!;
    const bgs = mine.map((c) => c.behind.map((layers) => behind(layers, colors)));
    const fails = (c: Oklch, i: number): boolean =>
      bgs[i]!.some((bg, k) => contrast(flatten(c, bg), bg) < mine[i]!.need[k]!);
    const failing = mine.map((_, i) => i).filter((i) => fails(now, i));
    if (failing.length === 0) continue;
    if (!edits.has(id) && !FIXED_ROLES.includes(roles.get(id)?.role)) {
      const fixed = ensureContrast({ ...now, alpha: 1 }, bgs.flat(), mine.flatMap((c) => c.need));
      if (mine.every((_, i) => !fails(fixed, i)) && Math.abs(fixed.l - now.l) < 0.25) {
        colors.set(id, fixed);
        continue;
      }
    }
    for (const i of failing) exceptions.set(mine[i]!.index, readableOn({ ...now, alpha: 1 }, bgs[i]!, Math.max(READABLE, Math.min(...mine[i]!.need))));
  }
  return { colors, exceptions };
}

const alphaOf = (c: Oklch): { alpha?: number } => (c.alpha === undefined ? {} : { alpha: c.alpha });

/** Nearest readable version. When it has to jump to the other side, it goes all the way. */
export function readableOn(color: Oklch, on: Oklch | readonly Oklch[], ratio = READABLE): Oklch {
  const bgs = Array.isArray(on) ? (on as readonly Oklch[]) : [on as Oklch];
  const worst = (c: Oklch): number => Math.min(...bgs.map((bg) => contrast(c, bg)));
  const fixed = ensureContrast(color, bgs, ratio);
  if (Math.abs(fixed.l - color.l) < 0.3 && worst(fixed) >= ratio) return fixed;
  const end = (l: number): Oklch => ({ l, c: Math.min(color.c, 0.02), h: bgs[0]!.h });
  const best = worst(end(0.985)) > worst(end(0.2)) ? end(0.985) : end(0.2);
  return ensureContrast(best, bgs, ratio);
}

/** Bring every role of a palette back in line after some of them were set by hand. */
export function repairPalette(p: Palette, fixed: ReadonlySet<keyof Palette>): Palette {
  const out = { ...p };
  const page = [out.ground, out.surface];
  const fix = (role: keyof Palette, bgs: Oklch[], ratio: number): void => {
    if (fixed.has(role)) return;
    if (bgs.every((bg) => contrast(out[role], bg) >= ratio)) return;
    out[role] = bgs.length === 1 ? readableOn(out[role], bgs[0]!, ratio) : ensureContrast(out[role], bgs, ratio);
  };
  fix('ink', page, 7);
  for (const role of ['muted', 'accent', 'accent2', 'success', 'warning', 'danger'] as const) fix(role, page, READABLE);
  fix('accentInk', [out.accent], READABLE);
  if (!fixed.has('line') && (fixed.has('ground') || fixed.has('surface'))) {
    const dark = out.ground.l < 0.55;
    out.line = toGamut({ ...out.ground, l: clamp(dark ? out.surface.l + 0.075 : out.ground.l - 0.07) });
  }
  return out;
}
