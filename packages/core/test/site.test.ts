import { converter, parse } from 'culori';
import { describe, expect, it } from 'vitest';
import {
  contrast, deltaE, findColors, fitPalette, flatten, formatLike, fromHex, mapSite, parseBare, parseColor, random, readSite,
  recolor, repairPalette, shades, suggest, toCss, toHex, toPalette, type ColorUse, type Palette, type Taste,
} from '../src/index.js';

const ref = converter('oklch');
const rnd = random(11);
const taste = (): Taste => ({ hue: rnd(), chroma: rnd(), lightness: rnd(), warmth: rnd(), ground: rnd(), second: rnd() });

describe('reading CSS colors', () => {
  it.each([
    '#abc', '#abcd', '#a1b2c3', '#a1b2c3d4', 'rgb(12, 200, 99)', 'rgb(12 200 99 / 40%)', 'rgba(1,2,3,.5)', 'rgb(10% 20% 30%)',
    'hsl(222, 47%, 11%)', 'hsl(222deg 47% 11% / 0.5)', 'hsl(0.6turn 80% 40%)', 'hwb(200 10% 30%)',
    'oklch(0.62 0.19 260)', 'oklch(62% 40% 260deg / .7)', 'oklab(0.6 0.1 -0.05)', 'lab(50% 40 -30)', 'lab(4 2 1)', 'lch(60 45 130)',
    'color(srgb 0.2 0.4 0.6)', 'color(srgb-linear 0.2 0.4 0.6)', 'color(display-p3 0.3 0.6 0.4)', 'rebeccapurple', 'White',
  ])('%s matches culori', (text) => {
    const ours = parseColor(text)!;
    const theirs = ref(parse(text.toLowerCase())!)!;
    expect(deltaE(ours, { l: theirs.l, c: theirs.c, h: theirs.h ?? 0 })).toBeLessThan(0.002);
    expect(ours.alpha ?? 1).toBeCloseTo(theirs.alpha ?? 1, 2);
  });

  it.each(['var(--x)', 'currentcolor', 'transparent', 'rgb(var(--c) / .5)', 'oklch(from red l c h)', '#12', 'solid', ''])(
    '%s is not a fixed color', (text) => expect(parseColor(text)).toBeNull());

  it('finds colors inside values and leaves the rest alone', () => {
    const found = (v: string, names = true): string[] => findColors(v, { names }).map((f) => f.text);
    expect(found('1px solid #eee')).toEqual(['#eee']);
    expect(found('linear-gradient(90deg, #f00 10%, rgb(0 0 0 / .5), white)')).toEqual(['#f00', 'rgb(0 0 0 / .5)', 'white']);
    expect(found('url(#abc) no-repeat, url("red.png")')).toEqual([]);
    expect(found('color-mix(in srgb, #123456 20%, var(--red))')).toEqual(['#123456']);
    expect(found('var(--white, white)')).toEqual(['white']);
    expect(found('white', false)).toEqual([]);
    expect(found('0 0 10px red-ish')).toEqual([]);
    // Tailwind 3 keeps the opacity in a variable: only the numbers are the color.
    expect(findColors('rgb(79 70 229 / var(--tw-bg-opacity, 1))')).toMatchObject([{ text: '79 70 229', bare: 'rgb' }]);
    expect(findColors('rgba(79, 70, 229, var(--o))')).toMatchObject([{ text: '79, 70, 229', bare: 'rgb' }]);
  });

  it('writes a color back in the style it was written', () => {
    const c = fromHex('#2f6f4e');
    expect(formatLike('#ABCDEF', c)).toBe('#2f6f4e');
    expect(formatLike('red', c)).toBe('#2f6f4e');
    expect(formatLike('rgba(0,0,0,.3)', { ...c, alpha: 0.3 })).toBe('rgb(47 111 78 / 0.3)');
    expect(formatLike('oklch(0 0 0)', c)).toBe(toCss(c));
    for (const [text, space] of [['222 47% 11%', 'hsl'], ['34 197 94', 'rgb'], ['0.6 0.1 200', 'oklch']] as const) {
      const out = formatLike(text, c, space);
      expect(out).not.toMatch(/[a-z(]/);
      expect(deltaE(parseBare(out, space)!, c)).toBeLessThan(0.004);
    }
    expect(parseBare('1px 2px', 'hsl')).toBeNull();
  });

  it('layers a see-through color', () => {
    expect(deltaE(flatten(parseColor('rgb(0 0 0 / .5)')!, fromHex('#ffffff')), fromHex('#808080'))).toBeLessThan(0.004);
  });
});

const u = (id: string, hex: string, rest: Omit<ColorUse, 'id' | 'color'> = {}): ColorUse => ({ id, color: parseColor(hex)!, ...rest });
const darkSite: ColorUse[] = [
  u('bg', '#0b1120', { backgroundArea: 0.8 }), u('card', '#151e32', { backgroundArea: 0.3 }),
  u('white', '#ffffff', { text: 40, onInteractive: 3 }), u('dim', '#94a3b8', { text: 20 }),
  u('brand', '#8b5cf6', { interactive: 6, text: 2 }), u('brand-hover', '#7c3aed', { like: 'brand' }),
  u('brand-pale', '#ddd6fe', { text: 1 }), u('shadow', 'rgb(0 0 0 / .4)', { shadow: true }),
  u('glow', 'rgb(139 92 246 / .4)', { shadow: true }), u('alarm', '#ef4444', { text: 1 }),
];
const texts = [
  { text: 'white', behind: [[{ id: 'bg' }]] }, { text: 'white', behind: [[{ id: 'card' }]] }, { text: 'white', behind: [[{ id: 'brand' }]] },
  { text: 'dim', behind: [[{ id: 'card' }]] }, { text: 'brand', behind: [[{ id: 'bg' }]] },
];

describe('a real page', () => {
  const reading = readSite(darkSite);

  it('reads mode, anchors and families', () => {
    expect(reading.mode).toBe('dark');
    expect(toHex(reading.palette.ground)).toBe('#0b1120');
    expect(toHex(reading.palette.accent)).toBe('#8b5cf6');
    const role = (id: string): unknown => reading.roles.get(id)!.role;
    expect([role('brand-hover'), role('brand-pale'), role('glow'), role('shadow'), role('alarm')]).toEqual(['accent', 'accent', 'accent', null, null]);
  });

  it('every text keeps nearly all the contrast it had, for any taste', () => {
    const before = new Map(darkSite.map((x) => [x.id, x.color]));
    for (let i = 0; i < 600; i++) {
      const target = fitPalette(taste(), reading.palette, 'dark');
      const { colors, exceptions } = mapSite({ uses: darkSite, reading, texts, target });
      texts.forEach((t, k) => {
        const id = t.behind[0]![0]!.id;
        const had = contrast(before.get(t.text)!, before.get(id)!);
        const now = contrast(exceptions.get(k) ?? colors.get(t.text)!, colors.get(id)!);
        expect(now).toBeGreaterThanOrEqual(Math.min(had - 0.06, Math.max(4.5, had * 0.88)) - 0.02);
      });
      for (const id of ['bg', 'card']) expect(Math.abs(colors.get(id)!.l - before.get(id)!.l)).toBeLessThan(0.002);
      expect(colors.get('alarm')).toBe(darkSite.at(-1)!.color);
      expect(colors.get('shadow')).toBe(darkSite[7]!.color);
    }
  });

  it('white shared by the page and a hand-colored button: only the button gets an exception', () => {
    const { exceptions } = mapSite({ uses: darkSite, reading, texts, target: null, edits: new Map([['brand', fromHex('#ffd400')]]) });
    expect([...exceptions.keys()]).toEqual([2]);
  });

  it('text on a gradient is readable over every stop', () => {
    const uses = [...darkSite, u('end', '#ec4899', { like: 'brand' })];
    const on = [{ text: 'white', behind: [[{ id: 'brand' }], [{ id: 'end' }]] }];
    const r = readSite(uses);
    for (let i = 0; i < 300; i++) {
      const { colors, exceptions } = mapSite({ uses, reading: r, texts: on, target: fitPalette(taste(), r.palette, 'dark') });
      const c = exceptions.get(0) ?? colors.get('white')!;
      for (const id of ['brand', 'end']) expect(contrast(c, colors.get(id)!)).toBeGreaterThan(3.4);
    }
  });

  it('with no palette and no edits, nothing changes', () => {
    const { colors, exceptions } = mapSite({ uses: darkSite, reading, texts, target: null });
    for (const x of darkSite) expect(colors.get(x.id)).toBe(x.color);
    expect(exceptions.size).toBe(0);
  });

  it('an edited button keeps readable text, and an edited text is left as chosen', () => {
    const yellow = fromHex('#ffe14d');
    const a = mapSite({ uses: darkSite, reading, texts, target: null, edits: new Map([['brand', yellow]]) });
    expect(toHex(a.colors.get('brand')!)).toBe('#ffe14d');
    const hover = a.colors.get('brand-hover')!;
    expect(Math.abs(hover.h - yellow.h)).toBeLessThan(1);
    expect(hover.l).toBeLessThan(yellow.l);
    expect(contrast(a.exceptions.get(2)!, yellow)).toBeGreaterThanOrEqual(4.5);
    const b = mapSite({ uses: darkSite, reading, texts, target: null, edits: new Map([['dim', fromHex('#20293a')]]) });
    expect(toHex(b.colors.get('dim')!)).toBe('#20293a');
  });

  it('pale tints stay pale when the brand color gets darker', () => {
    const src = readSite([
      u('bg', '#ffffff', { backgroundArea: 0.9 }), u('b', '#6366f1', { interactive: 5 }), u('t', '#111111', { text: 9 }),
    ]).palette;
    for (let i = 0; i < 200; i++) {
      const out = recolor(fromHex('#e0e7ff'), 'accent', src, toPalette(taste(), 'light'));
      expect(out.l).toBeGreaterThan(0.86);
    }
  });
});

describe('coloring by hand', () => {
  it('suggestions are always readable, distinct, and there are enough of them', () => {
    for (let i = 0; i < 400; i++) {
      const p = toPalette(taste(), i % 2 ? 'dark' : 'light');
      for (const [kind, current, against, ratio] of [
        ['background', p.accent, [p.accentInk], 4.5], ['background', p.ground, [p.ink], 4.5],
        ['text', p.ink, [p.surface], 4.5], ['border', p.muted, [p.surface], 3],
      ] as const) {
        const list = suggest({ kind, current, palette: p, against, ratio });
        expect(list.length).toBeGreaterThanOrEqual(4);
        list.forEach((c, k) => {
          for (const bg of against) expect(contrast(c, bg)).toBeGreaterThanOrEqual(ratio);
          list.slice(k + 1).forEach((d) => expect(deltaE(c, d)).toBeGreaterThan(0.015));
        });
      }
    }
  });

  it('shades run light to dark and contain the color itself', () => {
    const c = fromHex('#8b4a82');
    const s = shades(c);
    expect(s.map(toHex)).toContain('#8b4a82');
    s.slice(1).forEach((x, i) => expect(x.l).toBeLessThan(s[i]!.l));
  });

  it('a palette with hand-set roles is repaired around them', () => {
    for (let i = 0; i < 300; i++) {
      const p: Palette = { ...toPalette(taste(), 'light'), accent: fromHex('#ffd400') };
      const r = repairPalette(p, new Set(['accent']));
      expect(toHex(r.accent)).toBe('#ffd400');
      expect(contrast(r.accentInk, r.accent)).toBeGreaterThanOrEqual(4.5);
      const night = repairPalette({ ...p, ground: fromHex('#101010'), surface: fromHex('#1a1a1a') }, new Set(['ground', 'surface']));
      expect(contrast(night.ink, night.surface)).toBeGreaterThanOrEqual(7);
      expect(contrast(night.muted, night.surface)).toBeGreaterThanOrEqual(4.5);
    }
  });
});
