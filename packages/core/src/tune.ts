/** What the sliders and the ideas do to a palette. Anything not touched stays as the page has it. */
import { clamp, contrast, deltaE, ensureContrast, hueDelta, lerp, toGamut, wrapHue, type Oklch } from './color.js';
import { random } from './learner.js';
import { hasSecond, keepContrast, type Mode, type Palette } from './palette.js';
import { recommend, type PageFacts } from './recommend.js';

export interface Tune {
  /** Degrees. */ hue: number;
  /** 0 gray, 1 the strongest a screen can show at this lightness. */ power: number;
  /** -1 cool, 1 warm. */ warmth: number;
  /** -1 darker, 1 lighter page background. */ depth: number;
  /** Degrees. */ second: number;
}
export type Axis = keyof Tune;

export const strongest = (l: number, h: number): number => toGamut({ l, c: 0.4, h }).c;
const WARM = 66;
const COOL = 252;
const tintMax = (mode: Mode): number => (mode === 'dark' ? 0.034 : 0.026);
const NEUTRALS = ['ground', 'surface', 'line', 'ink', 'muted'] as const;
const SHARE = { ground: 1, surface: 1.05, line: 1.25, ink: 0.55, muted: 1 };

/** Where the thumbs stand for a palette. */
export function readTune(p: Palette, from: Palette, mode: Mode): Tune {
  const cos = Math.cos((hueDelta(p.ground.h, WARM) * Math.PI) / 180);
  return {
    hue: p.accent.h, power: clamp(p.accent.c / strongest(p.accent.l, p.accent.h)),
    warmth: clamp((cos >= 0 ? 1 : -1) * (p.ground.c / tintMax(mode)), -1, 1),
    depth: clamp((p.ground.l - from.ground.l) / 0.07, -1, 1), second: p.accent2.h,
  };
}

/** Text keeps the strength it had on the page. A brand color only has to stay readable: that is where the freedom is. */
export function holdPalette(p: Palette, own: Palette, keep: ReadonlySet<keyof Palette> = new Set()): Palette {
  const out = { ...p };
  const page = [out.ground, out.surface];
  const need = (r: keyof Palette, most: number): number[] =>
    [own.ground, own.surface].map((bg) => Math.min(most, keepContrast(contrast(own[r], bg))));
  for (const [r, most] of [['ink', 21], ['muted', 21], ['accent', 4.5], ['accent2', 4.5], ['success', 4.5], ['warning', 4.5], ['danger', 4.5]] as const) {
    if (!keep.has(r)) out[r] = ensureContrast(out[r], page, need(r, most));
  }
  if (!keep.has('accentInk')) out.accentInk = ensureContrast(out.accentInk, [out.accent], 4.5);
  return out;
}

/** Move one axis of a palette. */
export function tune(p: Palette, axis: Axis, value: number, own: Palette, mode: Mode): Palette {
  const out = { ...p };
  const pair = hasSecond(p);
  if (axis === 'hue') {
    const power = p.accent.c / strongest(p.accent.l, p.accent.h);
    // Lightness comes from the page again, or it would creep each time a color needed more contrast.
    const turn = (c: Oklch, l: number, h: number): Oklch => toGamut({ l, c: clamp(power) * strongest(l, h), h });
    out.accent = turn(p.accent, own.accent.l, value);
    if (pair) out.accent2 = { ...turn(p.accent2, own.accent2.l, wrapHue(value + hueDelta(p.accent.h, p.accent2.h))) };
    else out.accent2 = out.accent;
  } else if (axis === 'power') {
    out.accent = { ...p.accent, c: value * strongest(p.accent.l, p.accent.h) };
    out.accent2 = pair ? { ...p.accent2, c: value * strongest(p.accent2.l, p.accent2.h) } : out.accent;
  } else if (axis === 'second') {
    const c = Math.max(0.05, p.accent2.c / strongest(p.accent2.l, p.accent2.h) * strongest(own.accent2.l, value));
    out.accent2 = toGamut({ l: own.accent2.l, c, h: value });
  } else if (axis === 'warmth') {
    for (const r of NEUTRALS) {
      // Pure white cannot carry a tint. One hair darker, and it can.
      const l = r === 'ground' ? Math.min(p.ground.l, 1 - 0.02 * Math.abs(value)) : p[r].l;
      out[r] = toGamut({ l, c: Math.abs(value) * tintMax(mode) * SHARE[r], h: value < 0 ? COOL : WARM });
    }
  } else {
    const d = value * 0.07 - (p.ground.l - own.ground.l);
    for (const r of ['ground', 'surface', 'line'] as const) out[r] = toGamut({ ...p[r], l: clamp(p[r].l + d, 0.06, 1) });
  }
  return holdPalette(out, own);
}

/**
 * A palette made on one page, for another page of the site. Hue, strength and tint come along.
 * How light or dark things are belongs to each page.
 */
export function refit(p: Palette, made: Palette, own: Palette): Palette {
  const out = { ...own };
  for (const r of [...NEUTRALS, 'accent', 'accent2', 'accentInk'] as const) {
    out[r] = toGamut({ ...p[r], l: clamp(own[r].l + p[r].l - made[r].l) });
  }
  return holdPalette(out, own);
}

const looks = (a: Palette, b: Palette): number =>
  deltaE(a.accent, b.accent) + 0.5 * deltaE(a.accent2, b.accent2) + 2.5 * deltaE(a.ground, b.ground);

/**
 * Ideas around a palette. `freedom` 0: small steps from where you stand. 1: anywhere on the wheel, as strong as it gets.
 */
export function ideas(o: PageFacts & { around: Palette; freedom: number; batch: number; count?: number }): Palette[] {
  const { around, own, mode, freedom, batch, count = 8 } = o;
  const rnd = random(977 + batch * 131);
  const now = readTune(around, own, mode);
  const out: Palette[] = [];
  const fits = (p: Palette, least: number): boolean => looks(p, around) > least && out.every((o) => looks(o, p) > least);
  if (batch === 0 && freedom >= 0.4 && freedom <= 0.7) {
    for (const i of recommend(o, 5)) if (fits(i.palette, 0.05)) out.push(i.palette);
  }
  const reach = lerp(36, 180, freedom ** 1.15);
  for (let tries = 0; out.length < count && tries < 400; tries++) {
    const slot = out.length;
    // Spread over the reach, not clumped by chance.
    const h = wrapHue(now.hue + (((slot * 0.618 + rnd() * 0.35) % 1) * 2 - 1) * reach);
    if (freedom < 0.8 && Math.abs(hueDelta(h, own.danger.h)) < 16 && Math.abs(hueDelta(now.hue, h)) > 12) continue;
    if (freedom < 0.8 && h > 268 && h < 312 && !(now.hue > 262 && now.hue < 316)) continue;
    const power = clamp(now.power + (rnd() * 2 - 1) * lerp(0.45, 0.75, freedom), 0.08, lerp(0.8, 1, freedom));
    const warmth = clamp(now.warmth + (rnd() * 2 - 1) * lerp(0.6, 1.4, freedom), -1, 1);
    let p = tune(tune(tune(around, 'power', power, own, mode), 'hue', h, own, mode), 'warmth', warmth, own, mode);
    if (hasSecond(own) && freedom > 0.35) p = tune(p, 'second', wrapHue(h + (rnd() * 2 - 1) * lerp(40, 180, freedom)), own, mode);
    if (fits(p, tries > 250 ? 0.02 : lerp(0.055, 0.085, freedom))) out.push(p);
  }
  return out;
}
