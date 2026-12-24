/** One color was set by hand. Three ways to bring the rest of the page in line with it. */
import { clamp, contrast, ensureContrast, hueDelta, toGamut, wrapHue, type Oklch } from './color.js';
import { chromaCeiling, fitPalette, hasSecond, keepContrast, MAX_GROUND_CHROMA, toPalette, type Mode, type Palette, type Taste } from './palette.js';
import { ownTaste } from './recommend.js';
import type { Role } from './roles.js';
import type { SlotKind } from './suggest.js';

/** The first three are for a color with a hue, the last three for a gray, a black or a white. */
export type FollowKey = 'family' | 'pair' | 'star' | 'mono' | 'keep' | 'spark';

export interface FollowInput {
  /** The page's own colors. */
  own: Palette;
  mode: Mode;
  color: Oklch;
  kind: SlotKind;
  /** The job of the changed color, when it was changed everywhere it is used. */
  role?: Role | null;
}

export interface Follow {
  key: FollowKey;
  palette: Palette;
}

const NEUTRALS = ['ground', 'surface', 'line', 'ink', 'muted'] as const;
const isLight = (c: Oklch): boolean => c.l > 0.55;

/**
 * The page with its own backgrounds moved to where the new one stands. A small step carries
 * cards and lines along. Crossing from dark to light needs new text and new lines.
 */
function onNewGround(own: Palette, mode: Mode, role: 'ground' | 'surface', color: Oklch): { own: Palette; mode: Mode } {
  if (isLight(color) === isLight(own[role])) {
    const d = color.l - own[role].l;
    const out = { ...own };
    for (const r of ['ground', 'surface', 'line'] as const) out[r] = toGamut({ ...own[r], l: clamp(own[r].l + d) });
    out[role] = color;
    for (const r of ['ink', 'muted', 'accent', 'accent2'] as const) {
      out[r] = ensureContrast(own[r], [out.ground, out.surface], [own.ground, own.surface].map((bg) => keepContrast(contrast(own[r], bg))));
    }
    return { own: out, mode };
  }
  const other: Mode = isLight(color) ? 'light' : 'dark';
  const plain = toPalette({ hue: own.accent.h / 360, chroma: 0.6, lightness: 0.5, warmth: 0.5, ground: 0.4, second: 0 }, other);
  const d = color.l - plain[role].l;
  const out = { ...plain };
  for (const r of ['ground', 'surface', 'line'] as const) out[r] = toGamut({ ...plain[r], l: clamp(plain[r].l + d) });
  out[role] = color;
  const page = [out.ground, out.surface];
  out.ink = ensureContrast(plain.ink, page, 7);
  out.muted = ensureContrast(plain.muted, page, 4.5);
  out.accent = ensureContrast(own.accent, page, 4.5);
  out.accent2 = hasSecond(own) ? ensureContrast(own.accent2, page, 4.5) : out.accent;
  out.accentInk = plain.accentInk;
  return { own: out, mode: other };
}

/** Grays with one tint. What is behind text changes by a hair, so contrast is held again. */
function tinted(p: Palette, h: number, c: number): Palette {
  const share = { ground: 1, surface: 1.1, line: 1.3, ink: 0.6, muted: 1.1 };
  const out = { ...p };
  for (const r of NEUTRALS) {
    // Pure white cannot carry a tint. One hair darker, and it can.
    const l = r === 'ground' && p.ground.l > 0.988 && c > 0.004 ? 0.982 : p[r].l;
    out[r] = toGamut({ l, c: Math.min(c * share[r], MAX_GROUND_CHROMA), h });
  }
  for (const r of ['ink', 'muted', 'accent', 'accent2'] as const) {
    out[r] = ensureContrast(out[r], [out.ground, out.surface], [p.ground, p.surface].map((bg) => Math.max(1, contrast(p[r], bg) - 0.1)));
  }
  return out;
}

/** Brand colors with next to no color left. */
const quiet = (p: Palette): Palette => {
  const accent = { ...p.accent, c: Math.min(p.accent.c, 0.018) };
  return { ...p, accent, accent2: { ...p.accent2, c: Math.min(p.accent2.c, 0.018) } };
};

export function follow({ own: page, mode: pageMode, color, kind, role = null }: FollowInput): Follow[] {
  const moved = role === 'ground' || role === 'surface';
  const base = moved ? onNewGround(page, pageMode, role, color) : { own: page, mode: pageMode };
  const { own, mode } = base;
  const dark = mode === 'dark';
  const now = ownTaste(own, mode);
  const at = (h: number, rest: Partial<Taste>): Taste => ({ ...now, warmth: 0.5, ...rest, hue: wrapHue(h) / 360 });
  const strong = dark ? 0.017 : 0.011;

  // A section can wear a faint hue and still mean it. A gray button means gray.
  const colored = color.c > (kind === 'background' && role !== 'accent' && role !== 'accent2' ? 0.012 : 0.035);
  const isBrand = role === 'accent' || role === 'accent2';

  if (!colored) {
    const h = own.accent.h;
    const spark = Math.abs(hueDelta(58, h)) < 45 ? 235 : 55;
    return [
      { key: 'mono', palette: tinted(quiet(fitPalette(at(h, { chroma: 0, ground: 0, second: 0 }), own, mode)), color.h, Math.min(color.c, 0.004)) },
      { key: 'keep', palette: tinted(fitPalette(at(h, { chroma: Math.max(0.25, now.chroma * 0.6) }), own, mode), h, strong * 0.5) },
      { key: 'spark', palette: tinted(fitPalette(at(spark, { chroma: 0.7, second: 0 }), own, mode), spark, strong * 0.5) },
    ];
  }

  // How strong the page's brand color should be to stand next to this one.
  // Cream is a yellow. A button in that yellow on a light page is mud, so the brand turns to clay.
  const cream = kind === 'background' && !isBrand && !dark && color.h > 62 && color.h < 125;
  const h = cream ? 47 : color.h;
  const reach = clamp((color.c - 0.035) / (chromaCeiling(h) - 0.035));
  const chroma = kind === 'background' && !isBrand ? clamp(Math.max(reach, now.chroma * 0.8), 0.35, 0.8) : clamp(reach, 0.3, 0.9);
  const lead = role === 'accent' ? { accent: color } : undefined;
  // Straight across the wheel shouts. A little to the side of it does not. Green and red never meet.
  const across = ((): number => {
    for (const turn of [165, -165, 140, -140, 120, -120]) {
      const far = wrapHue(h + turn);
      if (Math.abs(hueDelta(far, own.danger.h)) > 18 && !(far > 268 && far < 312)) return far;
    }
    return wrapHue(h + 180);
  })();

  const family = fitPalette(at(h, { chroma, second: 0 }), own, mode, lead);
  // From blue, the page's second color can land on the violet every assistant reaches for. Go the other way.
  const violet = (x: number): boolean => x > 268 && x < 312;
  if (violet(family.accent2.h) && !violet(h)) {
    family.accent2 = toGamut({ ...family.accent2, h: wrapHue(h - hueDelta(h, family.accent2.h)) });
  }
  let pair = fitPalette(at(across, { chroma: chroma * 0.85, second: 0 }), own, mode);
  if (role === 'accent' && hasSecond(own)) {
    pair = { ...pair, accent: color, accentInk: family.accentInk, accent2: pair.accent };
  } else if (role === 'accent2') pair = { ...pair, accent2: color };
  const star = fitPalette(at(h, { chroma: 0, second: 0 }), own, mode);
  return [
    { key: 'family', palette: tinted(family, color.h, strong) },
    // A new page ground was chosen for its tint. The counterpart is then in the brand, not in the paper.
    { key: 'pair', palette: tinted(pair, moved ? color.h : across, strong * 0.8) },
    { key: 'star', palette: tinted(quiet(star), color.h, 0.0015) },
  ];
}
