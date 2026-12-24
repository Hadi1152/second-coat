/** Reading and writing the color syntaxes found in real style sheets. */
import { clamp, oklchToRgb, rgbToOklch, toCss, toHex, wrapHue, type Oklch, type Rgb } from './color.js';

const NAMES = new Map(
  `
  aliceblue:f0f8ff antiquewhite:faebd7 aqua:00ffff aquamarine:7fffd4 azure:f0ffff beige:f5f5dc
  bisque:ffe4c4 black:000000 blanchedalmond:ffebcd blue:0000ff blueviolet:8a2be2 brown:a52a2a
  burlywood:deb887 cadetblue:5f9ea0 chartreuse:7fff00 chocolate:d2691e coral:ff7f50
  cornflowerblue:6495ed cornsilk:fff8dc crimson:dc143c cyan:00ffff darkblue:00008b darkcyan:008b8b
  darkgoldenrod:b8860b darkgray:a9a9a9 darkgreen:006400 darkgrey:a9a9a9 darkkhaki:bdb76b
  darkmagenta:8b008b darkolivegreen:556b2f darkorange:ff8c00 darkorchid:9932cc darkred:8b0000
  darksalmon:e9967a darkseagreen:8fbc8f darkslateblue:483d8b darkslategray:2f4f4f
  darkslategrey:2f4f4f darkturquoise:00ced1 darkviolet:9400d3 deeppink:ff1493 deepskyblue:00bfff
  dimgray:696969 dimgrey:696969 dodgerblue:1e90ff firebrick:b22222 floralwhite:fffaf0
  forestgreen:228b22 fuchsia:ff00ff gainsboro:dcdcdc ghostwhite:f8f8ff gold:ffd700
  goldenrod:daa520 gray:808080 green:008000 greenyellow:adff2f grey:808080 honeydew:f0fff0
  hotpink:ff69b4 indianred:cd5c5c indigo:4b0082 ivory:fffff0 khaki:f0e68c lavender:e6e6fa
  lavenderblush:fff0f5 lawngreen:7cfc00 lemonchiffon:fffacd lightblue:add8e6 lightcoral:f08080
  lightcyan:e0ffff lightgoldenrodyellow:fafad2 lightgray:d3d3d3 lightgreen:90ee90 lightgrey:d3d3d3
  lightpink:ffb6c1 lightsalmon:ffa07a lightseagreen:20b2aa lightskyblue:87cefa
  lightslategray:778899 lightslategrey:778899 lightsteelblue:b0c4de lightyellow:ffffe0 lime:00ff00
  limegreen:32cd32 linen:faf0e6 magenta:ff00ff maroon:800000 mediumaquamarine:66cdaa
  mediumblue:0000cd mediumorchid:ba55d3 mediumpurple:9370db mediumseagreen:3cb371
  mediumslateblue:7b68ee mediumspringgreen:00fa9a mediumturquoise:48d1cc mediumvioletred:c71585
  midnightblue:191970 mintcream:f5fffa mistyrose:ffe4e1 moccasin:ffe4b5 navajowhite:ffdead
  navy:000080 oldlace:fdf5e6 olive:808000 olivedrab:6b8e23 orange:ffa500 orangered:ff4500
  orchid:da70d6 palegoldenrod:eee8aa palegreen:98fb98 paleturquoise:afeeee palevioletred:db7093
  papayawhip:ffefd5 peachpuff:ffdab9 peru:cd853f pink:ffc0cb plum:dda0dd powderblue:b0e0e6
  purple:800080 rebeccapurple:663399 red:ff0000 rosybrown:bc8f8f royalblue:4169e1
  saddlebrown:8b4513 salmon:fa8072 sandybrown:f4a460 seagreen:2e8b57 seashell:fff5ee sienna:a0522d
  silver:c0c0c0 skyblue:87ceeb slateblue:6a5acd slategray:708090 slategrey:708090 snow:fffafa
  springgreen:00ff7f steelblue:4682b4 tan:d2b48c teal:008080 thistle:d8bfd8 tomato:ff6347
  turquoise:40e0d0 violet:ee82ee wheat:f5deb3 white:ffffff whitesmoke:f5f5f5 yellow:ffff00
  yellowgreen:9acd32
  `.trim().split(/\s+/).map((pair) => pair.split(':') as [string, string]),
);

const D = Math.PI / 180;

/** Number, percentage of `full`, or `none`. Undefined when it is something else (var(), calc()). */
function num(token: string | undefined, full: number): number | undefined {
  if (token === undefined) return undefined;
  if (token === 'none') return 0;
  const m = /^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)(%?)$/i.exec(token);
  if (!m) return undefined;
  return m[2] ? (Number(m[1]) / 100) * full : Number(m[1]);
}
function angle(token: string | undefined): number | undefined {
  if (token === undefined) return undefined;
  const m = /^(.+?)(deg|rad|grad|turn)?$/i.exec(token);
  const v = num(m?.[1], 360);
  if (v === undefined) return undefined;
  const unit = { rad: 1 / D, grad: 0.9, turn: 360, deg: 1 }[(m![2] ?? 'deg').toLowerCase()]!;
  return wrapHue(v * unit);
}

const fromLinear = (v: number): number =>
  Math.abs(v) <= 0.0031308 ? v * 12.92 : Math.sign(v) * (1.055 * Math.abs(v) ** (1 / 2.4) - 0.055);
const linear = (v: number): number =>
  Math.abs(v) <= 0.04045 ? v / 12.92 : Math.sign(v) * ((Math.abs(v) + 0.055) / 1.055) ** 2.4;

function hslToRgb(h: number, s: number, l: number): Rgb {
  const f = (n: number): number => {
    const k = (n + h / 30) % 12;
    return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return [f(0), f(8), f(4)];
}

function labToRgb(L: number, a: number, b: number): Rgb {
  const fy = (L + 16) / 116;
  const inv = (t: number): number => (t ** 3 > 216 / 24389 ? t ** 3 : (116 * t - 16) / (24389 / 27));
  const X = 0.9642956764295677 * inv(fy + a / 500);
  const Y = L > 8 ? fy ** 3 : L / (24389 / 27);
  const Z = 0.8251046025104602 * inv(fy - b / 200);
  // XYZ (D50) straight to linear sRGB, Bradford adaptation included.
  return [
    fromLinear(3.1341359569958707 * X - 1.6173863321612538 * Y - 0.4906619460083532 * Z),
    fromLinear(-0.978795502912089 * X + 1.916254567259524 * Y + 0.03344273116131949 * Z),
    fromLinear(0.07195537988411677 * X - 0.2289768264158322 * Y + 1.405386058324125 * Z),
  ];
}

function p3ToRgb(r: number, g: number, b: number): Rgb {
  const [R, G, B] = [linear(r), linear(g), linear(b)];
  return [
    fromLinear(1.2249401762805598 * R - 0.22494017628055996 * G),
    fromLinear(-0.042056954709688163 * R + 1.0420569547096881 * G),
    fromLinear(-0.019637554590334432 * R - 0.078636045550631889 * G + 1.0982736001409663 * B),
  ];
}

/** One CSS color to OKLCH. Null for anything that is not a fixed color (var(), currentcolor...). */
export function parseColor(input: string): Oklch | null {
  const text = input.trim().toLowerCase();
  if (text[0] === '#') {
    const s = text.slice(1);
    if (!/^(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.test(s)) return null;
    const full = s.length <= 4 ? [...s].map((c) => c + c).join('') : s;
    const at = (i: number): number => parseInt(full.slice(i, i + 2), 16) / 255;
    return rgbToOklch([at(0), at(2), at(4)], full.length === 8 ? at(6) : undefined);
  }
  const named = NAMES.get(text);
  if (named) return parseColor('#' + named);

  const m = /^([a-z]+)\(([^()]*)\)$/.exec(text);
  if (!m) return null;
  const fn = m[1]!;
  const [main, slash] = m[2]!.split('/') as [string, string?];
  const parts = main.trim().split(/[\s,]+/).filter(Boolean);
  const space = fn === 'color' ? parts.shift() : '';
  const alphaText = slash?.trim() ?? parts[3];
  if (parts.length < 3 || parts.length > 4) return null;
  const alpha = alphaText === undefined ? 1 : num(alphaText, 1);
  if (alpha === undefined) return null;
  const [a, b, c] = parts;
  const done = (rgb: (number | undefined)[]): Oklch | null =>
    rgb.some((v) => v === undefined || Number.isNaN(v)) ? null : rgbToOklch(rgb as unknown as Rgb, clamp(alpha));
  const ok = (l?: number, ch?: number, h?: number): Oklch | null => {
    if (l === undefined || ch === undefined || h === undefined) return null;
    return { l: clamp(l), c: Math.max(0, ch), h, ...(alpha < 1 ? { alpha: clamp(alpha) } : {}) };
  };

  switch (fn) {
    case 'rgb': case 'rgba': return done([a, b, c].map((v) => { const n = num(v, 255); return n === undefined ? n : clamp(n / 255); }));
    case 'hsl': case 'hsla': case 'hwb': {
      const h = angle(a);
      // Modern syntax allows plain numbers where the old one needed %.
      const pct = (v?: string): number | undefined => { const n = num(v, 100); return n === undefined ? n : clamp(n / 100); };
      const [x, y] = [pct(b), pct(c)];
      if (h === undefined || x === undefined || y === undefined) return null;
      if (fn !== 'hwb') return done([...hslToRgb(h, x, y)]);
      if (x + y >= 1) return done([x / (x + y), x / (x + y), x / (x + y)]);
      return done(hslToRgb(h, 1, 0.5).map((v) => v * (1 - x - y) + x));
    }
    case 'oklch': return ok(num(a, 1), num(b, 0.4), angle(c));
    case 'oklab': {
      const [l, x, y] = [num(a, 1), num(b, 0.4), num(c, 0.4)];
      if (l === undefined || x === undefined || y === undefined) return null;
      return ok(l, Math.hypot(x, y), wrapHue(Math.atan2(y, x) / D));
    }
    case 'lab': case 'lch': {
      const l = num(a, 100);
      const polar = fn === 'lch';
      const x = num(b, polar ? 150 : 125);
      const y = polar ? angle(c) : num(c, 125);
      if (l === undefined || x === undefined || y === undefined) return null;
      return done([...(polar ? labToRgb(l, x * Math.cos(y * D), x * Math.sin(y * D)) : labToRgb(l, x, y))]);
    }
    case 'color': {
      const v = [num(a, 1), num(b, 1), num(c, 1)];
      if (v.some((n) => n === undefined)) return null;
      const [r, g, bl] = v as [number, number, number];
      if (space === 'srgb') return done([r, g, bl]);
      if (space === 'srgb-linear') return done([r, g, bl].map(fromLinear));
      if (space === 'display-p3') return done([...p3ToRgb(r, g, bl)]);
      return null;
    }
    default: return null;
  }
}

export interface FoundColor {
  start: number;
  end: number;
  text: string;
  color: Oklch;
  /** The text is only the numbers inside this function, because the opacity is a variable. */
  bare?: BareSpace;
}

const BARE_ALPHA = /\b(rgb|hsl|oklch)a?\(\s*([\d.%\s,+-]+?|[\d.]+deg[\d.%\s,]+?)\s*[/,]\s*var\([^()]*(?:\([^()]*\))?[^()]*\)\s*\)/gi;

const TOKEN = /#[0-9a-f]{3,8}(?![\w-])|\b(?:rgba?|hsla?|hwb|oklch|oklab|lab|lch|color)\([^()]*\)|(?<![\w\-#.$@/])[a-z]{3,20}(?![\w\-(.:])/gi;

/** Every fixed color inside a CSS value. URLs, strings and variable names are skipped. */
export function findColors(value: string, options: { names?: boolean } = {}): FoundColor[] {
  const blank = (s: string): string => ' '.repeat(s.length);
  const out: FoundColor[] = [];
  const masked = value.replace(BARE_ALPHA, (all: string, fn: string, numbers: string, at: number) => {
    const bare = fn.toLowerCase() as BareSpace;
    const color = parseBare(numbers, bare);
    if (color) {
      const start = at + all.indexOf(numbers);
      out.push({ start, end: start + numbers.length, text: numbers, color, bare });
    }
    return blank(all);
  });
  const text = masked.replace(/url\([^)]*\)|"[^"]*"|'[^']*'|--[\w-]+/gi, blank);
  for (const m of text.matchAll(TOKEN)) {
    const t = m[0];
    const isName = t[0] !== '#' && !t.includes('(');
    if (isName && !options.names) continue;
    const color = parseColor(t);
    if (color) out.push({ start: m.index, end: m.index + t.length, text: value.slice(m.index, m.index + t.length), color });
  }
  return out.sort((x, y) => x.start - y.start);
}

function toHsl(color: Oklch): [number, number, number] {
  const [r, g, b] = oklchToRgb(color);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (d < 1e-6) return [0, 0, l * 100];
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [wrapHue(h * 60), Math.min(1, s) * 100, l * 100];
}

const n = (v: number, d = 1): string => String(Number(v.toFixed(d)));

/** Color functions that a bare list of numbers can be meant for: `--primary: 222 47% 11%`. */
export type BareSpace = 'hsl' | 'rgb' | 'oklch';

/** Write a color the way the original was written, so a diff stays easy to read. */
export function formatLike(original: string, color: Oklch, bare?: BareSpace): string {
  const text = original.trim().toLowerCase();
  const alpha = color.alpha ?? 1;
  const tail = alpha < 1 ? ` / ${n(alpha, 3)}` : '';
  const rgb = (): string[] => oklchToRgb(color).map((v) => String(Math.round(v * 255)));
  if (bare) {
    if (bare === 'rgb') return rgb().join(text.includes(',') ? ', ' : ' ') + tail;
    if (bare === 'oklch') return /\((.*)\)/.exec(toCss(color))![1]!;
    const [h, s, l] = toHsl(color);
    return `${n(h)} ${n(s)}% ${n(l)}%${tail}`;
  }
  if (text.startsWith('oklch') || text.startsWith('oklab')) return toCss(color);
  if (text.startsWith('hsl')) {
    const [h, s, l] = toHsl(color);
    return `hsl(${n(h)} ${n(s)}% ${n(l)}%${tail})`;
  }
  if (text.startsWith('rgb') && alpha < 1) return `rgb(${rgb().join(' ')}${tail})`;
  return toHex(color);
}

/** Read `222 47% 11%` as the color it becomes inside hsl(). */
export function parseBare(value: string, space: BareSpace): Oklch | null {
  return /[a-z#(]/i.test(value.replace(/deg|none/gi, '')) ? null : parseColor(`${space}(${value.trim()})`);
}

/** Put a see-through color on top of a solid one. */
export function flatten(top: Oklch, bottom: Oklch): Oklch {
  const a = top.alpha ?? 1;
  if (a >= 1) return top;
  const [r1, g1, b1] = oklchToRgb(top);
  const [r2, g2, b2] = oklchToRgb(bottom);
  return rgbToOklch([r1 * a + r2 * (1 - a), g1 * a + g2 * (1 - a), b1 * a + b2 * (1 - a)]);
}
