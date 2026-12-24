/** Color math: sRGB <-> OKLCH, WCAG contrast, gamut mapping. No dependencies. */

/** l and c are the usual OKLCH numbers, h is in degrees (0-360), alpha is 0-1. */
export interface Oklch {
  l: number;
  c: number;
  h: number;
  alpha?: number;
}

/** Gamma-encoded sRGB, each channel 0-1. */
export type Rgb = readonly [r: number, g: number, b: number];

export const clamp = (x: number, lo = 0, hi = 1): number => Math.min(hi, Math.max(lo, x));
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const wrapHue = (h: number): number => ((h % 360) + 360) % 360;

/** Shortest signed distance from hue a to hue b, in degrees (-180 to 180). */
export const hueDelta = (a: number, b: number): number => wrapHue(b - a + 180) - 180;

const toLinear = (v: number): number => {
  const a = Math.abs(v);
  return a <= 0.04045 ? v / 12.92 : Math.sign(v) * ((a + 0.055) / 1.055) ** 2.4;
};
const toGamma = (v: number): number => {
  const a = Math.abs(v);
  return a <= 0.0031308 ? v * 12.92 : Math.sign(v) * (1.055 * a ** (1 / 2.4) - 0.055);
};

export function rgbToOklch([r, g, b]: Rgb, alpha?: number): Oklch {
  const R = toLinear(r);
  const G = toLinear(g);
  const B = toLinear(b);
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const Bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  const c = Math.hypot(A, Bb);
  const out: Oklch = { l: L, c, h: c < 1e-5 ? 0 : wrapHue((Math.atan2(Bb, A) * 180) / Math.PI) };
  if (alpha !== undefined && alpha !== 1) out.alpha = alpha;
  return out;
}

/** May return channels outside 0-1 when the color is outside sRGB. */
export function oklchToRgbRaw({ l: L, c, h }: Oklch): Rgb {
  const rad = (h * Math.PI) / 180;
  const a = c * Math.cos(rad);
  const b = c * Math.sin(rad);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    toGamma(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    toGamma(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    toGamma(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ];
}

const GAMUT_EPS = 1e-4;
export const inGamut = (c: Oklch): boolean =>
  oklchToRgbRaw(c).every((v) => v >= -GAMUT_EPS && v <= 1 + GAMUT_EPS);

/** Bring a color inside sRGB by lowering chroma only. Lightness and hue stay put. */
export function toGamut(color: Oklch): Oklch {
  const base: Oklch = { ...color, l: clamp(color.l), c: Math.max(0, color.c) };
  if (inGamut(base)) return base;
  let lo = 0;
  let hi = base.c;
  for (let i = 0; i < 22; i++) {
    const mid = (lo + hi) / 2;
    if (inGamut({ ...base, c: mid })) lo = mid;
    else hi = mid;
  }
  return { ...base, c: lo };
}

export function oklchToRgb(color: Oklch): Rgb {
  const [r, g, b] = oklchToRgbRaw(toGamut(color));
  return [clamp(r), clamp(g), clamp(b)];
}

const byte = (v: number): number => Math.round(clamp(v) * 255);

export function toHex(color: Oklch): string {
  const [r, g, b] = oklchToRgb(color);
  const parts = [byte(r), byte(g), byte(b)];
  if (color.alpha !== undefined && color.alpha < 1) parts.push(byte(color.alpha));
  return '#' + parts.map((v) => v.toString(16).padStart(2, '0')).join('');
}

export function fromHex(hex: string): Oklch {
  const s = hex.replace('#', '');
  const full = s.length <= 4 ? [...s].map((ch) => ch + ch).join('') : s;
  if (!/^([0-9a-f]{6}|[0-9a-f]{8})$/i.test(full)) throw new Error(`Not a hex color: ${hex}`);
  const at = (i: number): number => parseInt(full.slice(i, i + 2), 16) / 255;
  return rgbToOklch([at(0), at(2), at(4)], full.length === 8 ? at(6) : undefined);
}

/** CSS text, rounded the way it is written to tokens.css. */
export function toCss(color: Oklch): string {
  const { l, c, h, alpha } = toGamut(color);
  const n = (v: number, d: number): string => String(Number(v.toFixed(d)));
  const tail = alpha !== undefined && alpha < 1 ? ` / ${n(alpha, 3)}` : '';
  return `oklch(${n(l, 4)} ${n(c, 4)} ${n(c < 5e-5 ? 0 : h, 2)}${tail})`;
}

/** WCAG relative luminance, measured on the 8-bit color a screen really shows. */
export function luminance(color: Oklch, exact = false): number {
  const [r, g, b] = oklchToRgb(color).map((v) => toLinear(exact ? v : byte(v) / 255)) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** `exact` skips the 8-bit rounding, as an audit tool reading oklch() text would. */
export function contrast(a: Oklch, b: Oklch, exact = false): number {
  const x = luminance(a, exact);
  const y = luminance(b, exact);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** Distance the eye sees between two colors (plain euclidean distance in OKLab). */
export function deltaE(a: Oklch, b: Oklch): number {
  const p = (c: Oklch): [number, number] => {
    const r = (c.h * Math.PI) / 180;
    return [c.c * Math.cos(r), c.c * Math.sin(r)];
  };
  const [a1, b1] = p(a);
  const [a2, b2] = p(b);
  return Math.hypot(a.l - b.l, a1 - a2, b1 - b2);
}

/**
 * Make `color` readable on every background: move lightness first and only as far as needed.
 * Chroma drops only when the gamut forces it. Hue never changes.
 */
export function ensureContrast(
  color: Oklch,
  backgrounds: readonly Oklch[],
  /** One ratio for all, or one per background. */
  ratio: number | readonly number[],
): Oklch {
  // 0.02 of headroom absorbs the rounding when the value is written out as CSS text.
  const need = backgrounds.map((_, i) => (typeof ratio === 'number' ? ratio : ratio[i]!) + 0.02);
  const ok = (c: Oklch): boolean =>
    backgrounds.every((bg, i) => contrast(c, bg) >= need[i]! && contrast(c, bg, true) >= need[i]!);
  const start = toGamut(color);
  if (ok(start)) return start;

  const search = (end: 0 | 1): Oklch | undefined => {
    if (!ok(toGamut({ ...color, l: end }))) return undefined;
    let bad = start.l;
    let good: number = end;
    for (let i = 0; i < 18; i++) {
      const mid = (bad + good) / 2;
      if (ok(toGamut({ ...color, l: mid }))) good = mid;
      else bad = mid;
    }
    return toGamut({ ...color, l: good });
  };
  const options = [search(0), search(1)].filter((c): c is Oklch => c !== undefined);
  if (options.length === 0) {
    // No single color can satisfy these backgrounds: return the best extreme.
    const worst = (c: Oklch): number => Math.min(...backgrounds.map((bg) => contrast(c, bg)));
    const black: Oklch = { ...color, l: 0, c: 0 };
    const white: Oklch = { ...color, l: 1, c: 0 };
    return worst(black) > worst(white) ? black : white;
  }
  return options.reduce((best, c) => (Math.abs(c.l - start.l) < Math.abs(best.l - start.l) ? c : best));
}
