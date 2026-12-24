/** Colors to offer when someone recolors one thing by hand. */
import { clamp, contrast, deltaE, ensureContrast, toGamut, wrapHue, type Oklch } from './color.js';
import { chromaCeiling, MAX_GROUND_CHROMA, type Palette } from './palette.js';

export type SlotKind = 'background' | 'text' | 'border' | 'fill' | 'stroke';

export interface SuggestInput {
  kind: SlotKind;
  current: Oklch;
  palette: Palette;
  /** What it must stay readable against: the text on it, or the background behind it. */
  against: readonly Oklch[];
  /** 4.5 for text, 3 for borders and icons. */
  ratio: number;
}

/** Nine steps of one hue, light to dark. The step nearest to the color is the color itself. */
export function shades(color: Oklch): Oklch[] {
  const steps = [0.97, 0.92, 0.84, 0.74, 0.64, 0.54, 0.44, 0.34, 0.24];
  const near = steps.reduce((a, b) => (Math.abs(b - color.l) < Math.abs(a - color.l) ? b : a));
  return steps.map((l) => {
    if (l === near) return toGamut({ ...color, alpha: 1 });
    // Very light and very dark steps carry less chroma, or they would glow.
    const room = 1 - Math.abs(l - 0.58) * 1.35;
    return toGamut({ l, c: Math.min(color.c, chromaCeiling(color.h)) * clamp(room, 0.12, 1), h: color.h });
  });
}

/** Up to eight distinct colors that suit the page and are all readable where they will be used. */
export function suggest({ kind, current, palette, against, ratio }: SuggestInput): Oklch[] {
  // A page or card background, as opposed to a button.
  const big = kind === 'background' && current.c < 0.045 && Math.abs(current.l - palette.ground.l) < 0.12;
  const turn = (d: number, k = 1): Oklch => {
    const h = wrapHue(palette.accent.h + d);
    return { l: palette.accent.l, c: Math.min(chromaCeiling(h), Math.max(0.075, palette.accent.c * k)), h };
  };
  const tint = (from: Oklch, dl: number, c: number): Oklch => ({
    l: clamp(from.l + dl), c: Math.min(c, MAX_GROUND_CHROMA), h: palette.accent.h,
  });
  const dark = palette.ground.l < 0.55;
  const list: Oklch[] = big
    ? [
        palette.ground, palette.surface,
        tint(palette.ground, dark ? 0.05 : -0.03, 0.012), tint(palette.ground, dark ? 0.09 : -0.06, 0.02),
        tint(palette.surface, 0, 0.024), palette.ink, palette.accent, palette.accent2,
        ...[78, 255, 150, 15, 200, 310].map((h) => ({ ...tint(palette.ground, 0, 0.022), h })),
      ]
    : [
        palette.accent, palette.accent2, palette.ink, palette.muted,
        turn(35), turn(-35), turn(180, 0.85), turn(120, 0.85), turn(-120, 0.85),
      ];
  // Spares, used only when the ones above collapse into each other.
  const sign = dark ? 1 : -1;
  list.push(...(big
    ? [0.12, 0.16, 0.2].map((d) => tint(palette.ground, sign * d, 0.02))
    : [turn(60), turn(-70), turn(155), { ...turn(0), l: palette.accent.l + 0.13 * sign }, { ...turn(0), l: palette.accent.l + 0.22 * sign }]));

  // Page backgrounds sit close together, and small steps between them are easy to see.
  const apart = big ? 0.016 : 0.045;
  const out: Oklch[] = [];
  for (const raw of list) {
    const c = ensureContrast({ ...toGamut(raw), alpha: 1 }, against, ratio);
    if (against.some((bg) => contrast(c, bg) < ratio)) continue;
    if (deltaE(c, current) < apart || out.some((o) => deltaE(o, c) < apart)) continue;
    out.push(c);
    if (out.length === 8) break;
  }
  return out;
}
