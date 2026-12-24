import { clamp, contrast, deltaE, ensureContrast, hueDelta, lerp, toGamut, wrapHue, type Oklch } from './color.js';
import type { Role } from './roles.js';

/** A taste is one point in a space with 6 axes. Every value is between 0 and 1. */
export interface Taste {
  /** Circular: 0 and 1 are the same hue. */
  hue: number;
  /** Quiet to strong. */
  chroma: number;
  /** How light the main color is. */
  lightness: number;
  /** Grays: cool to warm. 0.5 is a plain gray. */
  warmth: number;
  /** Depth of the page background, and how far cards stand off it. */
  ground: number;
  /** 0 = a single brand color, 1 = a second one far away. */
  second: number;
}

export type Mode = 'light' | 'dark';
export type Palette = Record<Exclude<Role, 'data'>, Oklch>;

/** Below this, `accent2` is simply `accent`. */
export const SECOND_COLOR_FROM = 0.4;
/** Backgrounds never carry more chroma than this. */
export const MAX_GROUND_CHROMA = 0.03;

/**
 * Highest chroma we allow per hue. Loud yellow and green are harder on the eye than
 * loud blue, so they get a lower ceiling. [hue in degrees, ceiling]
 */
const CEILING: readonly (readonly [number, number])[] = [
  [0, 0.175],
  [30, 0.17],
  [55, 0.14],
  [85, 0.125],
  [110, 0.115],
  [140, 0.125],
  [165, 0.115],
  [195, 0.105],
  [230, 0.135],
  [262, 0.185],
  [290, 0.175],
  [325, 0.165],
  [360, 0.175],
];

export function chromaCeiling(hue: number): number {
  const h = wrapHue(hue);
  for (let i = 1; i < CEILING.length; i++) {
    const [h1, c1] = CEILING[i]!;
    const [h0, c0] = CEILING[i - 1]!;
    if (h <= h1) return lerp(c0, c1, (h - h0) / (h1 - h0));
  }
  return CEILING[0]![1];
}

/**
 * Chroma of a brand color. A gentle curve keeps the middle of the axis on the quiet side.
 * Yellow and olive turn to mud when they are too gray on a light page, so they start higher.
 */
function brandChroma(hue: number, amount: number, dark: boolean): number {
  const nearYellow = clamp(1 - Math.abs(hueDelta(95, hue)) / 45);
  const floor = 0.035 + (dark ? 0 : 0.022 * nearYellow);
  return floor + (chromaCeiling(hue) - floor) * clamp(amount) ** 1.15;
}

/** Add two tints as vectors, so that opposite hues cancel out instead of jumping. */
function mixTint(parts: readonly (readonly [c: number, h: number])[]): { c: number; h: number } {
  let a = 0;
  let b = 0;
  for (const [c, h] of parts) {
    a += c * Math.cos((h * Math.PI) / 180);
    b += c * Math.sin((h * Math.PI) / 180);
  }
  return { c: Math.hypot(a, b), h: wrapHue((Math.atan2(b, a) * 180) / Math.PI) };
}

const COOL = 255;
const WARM = 78;

/** Status colors keep the meaning people already know, whatever the taste is. */
const STATUS = {
  light: {
    success: { l: 0.5, c: 0.115, h: 150 },
    warning: { l: 0.53, c: 0.115, h: 68 },
    danger: { l: 0.52, c: 0.175, h: 27 },
  },
  dark: {
    success: { l: 0.77, c: 0.125, h: 152 },
    warning: { l: 0.82, c: 0.125, h: 80 },
    danger: { l: 0.72, c: 0.15, h: 25 },
  },
} as const;

export interface PaletteOptions {
  /** Keep the user's brand color. Its lightness still moves if it would be unreadable. */
  accent?: Oklch;
}

/** Turn a taste into a full palette that always passes the contrast rules in the spec. */
export function toPalette(t: Taste, mode: Mode, lock?: PaletteOptions): Palette {
  const dark = mode === 'dark';
  const hue = lock?.accent?.h ?? wrapHue(t.hue * 360);
  const g = clamp(t.ground);

  // Grays: a cool or warm tint, plus a trace of the main hue so they belong together.
  const w = (clamp(t.warmth) - 0.5) * 2;
  const tint = mixTint([
    [Math.abs(w) * (dark ? 0.018 : 0.013), w < 0 ? COOL : WARM],
    [dark ? 0.006 : 0.0035, hue],
  ]);
  const gray = (l: number, k: number): Oklch =>
    toGamut({ l, c: Math.min(tint.c * k, MAX_GROUND_CHROMA), h: tint.h });

  const ground = dark ? gray(lerp(0.265, 0.14, g), 1) : gray(lerp(0.985, 0.925, g), lerp(0.45, 1.15, g));
  const surface = dark
    ? gray(ground.l + lerp(0.028, 0.055, g), 1.1)
    : gray(lerp(0.999, 0.988, g), lerp(0.15, 0.4, g));
  const line = dark ? gray(surface.l + 0.075, 1.3) : gray(ground.l - lerp(0.075, 0.06, g), 1.2);
  const page = [ground, surface];

  const ink = ensureContrast(dark ? gray(0.945, 0.5) : gray(0.235, 1.3), page, 7);
  const muted = ensureContrast(dark ? gray(0.725, 1.2) : gray(0.5, 1.5), page, 4.5);

  // On light pages a quiet main color also has to be deep: mid-light and gray looks washed out.
  const washed = clamp((0.35 - t.chroma) / 0.35) * clamp(t.lightness) * 0.14;
  const accentL = dark
    ? lerp(0.6, 0.87, clamp(t.lightness))
    : lerp(0.33, 0.62, clamp(t.lightness)) - washed;
  const accent = ensureContrast(
    lock?.accent ? { ...lock.accent, alpha: 1 } : { l: accentL, c: brandChroma(hue, t.chroma, dark), h: hue },
    page,
    4.5,
  );
  const accentInk = ensureContrast(
    { l: accent.l > 0.62 ? 0.18 : 0.985, c: accent.l > 0.62 ? 0.02 : 0.006, h: accent.h },
    [accent],
    4.5,
  );

  let accent2 = accent;
  if (t.second > SECOND_COLOR_FROM) {
    const far = (clamp(t.second) - SECOND_COLOR_FROM) / (1 - SECOND_COLOR_FROM);
    const h2 = wrapHue(hue + lerp(45, 180, far));
    const c2 = brandChroma(h2, t.chroma, dark);
    // A little lighter than the main color on light pages, so it reads as a spark, not as mud.
    const l2 = dark ? Math.max(accent.l, 0.74) : Math.max(accent.l, 0.56);
    accent2 = ensureContrast({ l: l2, c: c2, h: h2 }, page, 4.5);
  }

  const status = (name: 'success' | 'warning' | 'danger'): Oklch =>
    ensureContrast(STATUS[mode][name], page, 4.5);

  return {
    ground,
    surface,
    line,
    ink,
    muted,
    accent,
    accentInk,
    accent2,
    success: status('success'),
    warning: status('warning'),
    danger: status('danger'),
  };
}

/** On the `second` axis: the pair of brand colors stays exactly as far apart as the page has it. */
export const KEEP_PAIR = 0.2;

/** A page has a second brand color when its two anchors are clearly different. */
export const hasSecond = (p: Palette): boolean => deltaE(p.accent, p.accent2) > 0.05;

/**
 * A taste in the depth of an existing page. Lightness is what makes a page look crisp or
 * hazy, so it belongs to the page and stays: blacks stay black, white stays white, text
 * keeps its strength. The taste decides hue, chroma and tint.
 */
export function fitPalette(t: Taste, own: Palette, mode: Mode, lock?: PaletteOptions): Palette {
  const dark = mode === 'dark';
  const hue = lock?.accent?.h ?? wrapHue(t.hue * 360);
  const w = (clamp(t.warmth) - 0.5) * 2;
  const tint = mixTint([
    [Math.abs(w) * (dark ? 0.018 : 0.013), w < 0 ? COOL : WARM],
    [dark ? 0.009 : 0.005, hue],
  ]);
  const amount = lerp(0.35, 1.45, clamp(t.ground));
  const gray = (role: 'ground' | 'surface' | 'line' | 'ink' | 'muted', k: number): Oklch => {
    // A page that already has rich navy blacks keeps some of that richness in the new hue.
    const c = Math.max(tint.c * k * amount, own[role].c * lerp(0.35, 0.9, clamp(t.ground)));
    // Pure white cannot carry a tint. One hair darker, and it can.
    const l = role === 'ground' && own.ground.l > 0.988 ? 0.99 - 0.008 * amount : own[role].l;
    return toGamut({ l, c: Math.min(c, MAX_GROUND_CHROMA), h: tint.h });
  };

  const chroma = lock?.accent ? lock.accent.c : brandChroma(hue, t.chroma, dark);
  const step = lock?.accent ? 0 : lerp(-0.05, 0.05, clamp(t.lightness));
  const accent: Oklch = lock?.accent
    ? { ...lock.accent, alpha: 1 }
    : toGamut({ l: clamp(own.accent.l + step, 0.2, 0.93), c: chroma, h: hue });

  let accent2 = accent;
  if (hasSecond(own)) {
    const has = hueDelta(own.accent.h, own.accent2.h);
    // At 0.2 the pair stands as far apart as the page has it. Below that the two move closer,
    // like orange and gold. High values open them up to a real contrast.
    const apart = has * lerp(0.42, 1, clamp(t.second / KEEP_PAIR));
    const far = Math.max(0, (clamp(t.second) - SECOND_COLOR_FROM) / (1 - SECOND_COLOR_FROM));
    const side = apart < 0 ? -1 : 1;
    const h2 = wrapHue(hue + side * lerp(Math.abs(apart), Math.max(Math.abs(apart), 170), far));
    const ratio = own.accent.c > 0.03 ? clamp(own.accent2.c / own.accent.c, 0.5, 1.5) : 1;
    accent2 = toGamut({
      l: clamp(own.accent2.l + step, 0.2, 0.93), c: Math.min(chroma * ratio, chromaCeiling(h2) * 1.1), h: h2,
    });
  }

  const out: Palette = {
    ...own,
    ground: gray('ground', 1),
    surface: gray('surface', dark ? 1.1 : 0.5),
    line: gray('line', 1.3),
    ink: gray('ink', dark ? 0.5 : 1.2),
    muted: gray('muted', 1.2),
    accent,
    accent2,
  };
  // Hues of equal lightness differ a little in contrast. Give back what was lost, no more.
  const page = [out.ground, out.surface];
  const before = [own.ground, own.surface];
  const hold = (role: 'ink' | 'muted' | 'accent' | 'accent2'): void => {
    if (role === 'accent2' && out.accent2 === out.accent) return;
    // One brand color stands in for both of the page's, so it has to be as strong as the stronger.
    const twin = role === 'accent' && out.accent2 === out.accent ? own.accent2 : own[role];
    out[role] = ensureContrast(
      out[role], page, before.map((bg) => keepContrast(Math.max(contrast(own[role], bg), contrast(twin, bg)))),
    );
  };
  hold('ink');
  hold('muted');
  if (!lock?.accent) hold('accent');
  if (accent2 === accent) out.accent2 = out.accent;
  else hold('accent2');
  out.accentInk = ensureContrast(own.accentInk, [out.accent], keepContrast(contrast(own.accentInk, own.accent)));
  return out;
}

/** The least contrast a text may end up with, given what it had: nearly all of it. */
export const keepContrast = (had: number): number => Math.min(had - 0.05, Math.max(4.5, had * 0.88));
