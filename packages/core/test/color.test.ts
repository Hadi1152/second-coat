import { converter, wcagContrast } from 'culori';
import { describe, expect, it } from 'vitest';
import {
  contrast, deltaE, ensureContrast, fromHex, inGamut, oklchToRgbRaw, random, rgbToOklch,
  toGamut, toHex, type Oklch, type Rgb,
} from '../src/index.js';

const culoriOklch = converter('oklch');
const culoriRgb = converter('rgb');
const rnd = random(1);

describe('color conversions', () => {
  it('match culori on 10,000 random colors', () => {
    let worst = 0;
    for (let i = 0; i < 10_000; i++) {
      const rgb: Rgb = [rnd(), rnd(), rnd()];
      const ours = rgbToOklch(rgb);
      const theirs = culoriOklch({ mode: 'rgb', r: rgb[0], g: rgb[1], b: rgb[2] });
      worst = Math.max(worst, deltaE(ours, { l: theirs.l, c: theirs.c, h: theirs.h ?? 0 }));

      const back = oklchToRgbRaw(ours);
      const ref = culoriRgb({ mode: 'oklch', ...ours });
      worst = Math.max(worst, Math.abs(back[0] - ref.r), Math.abs(back[1] - ref.g), Math.abs(back[2] - ref.b));
      worst = Math.max(worst, ...back.map((v, k) => Math.abs(v - rgb[k]!)));
    }
    expect(worst).toBeLessThan(0.001);
  });

  it('contrast matches culori', () => {
    for (let i = 0; i < 2000; i++) {
      const hex = (): string => '#' + Math.floor(rnd() * 0xffffff).toString(16).padStart(6, '0');
      const [a, b] = [hex(), hex()];
      expect(contrast(fromHex(a), fromHex(b))).toBeCloseTo(wcagContrast(a, b), 4);
    }
  });

  it('hex survives a round trip', () => {
    for (const h of ['#000000', '#ffffff', '#6d28d9', '#0f08', '#12345680']) {
      const full = h.length === 5 ? '#00ff0088' : h;
      expect(toHex(fromHex(h))).toBe(full);
    }
    expect(() => fromHex('#12')).toThrow();
  });
});

describe('gamut and contrast repair', () => {
  it('fits by lowering chroma only', () => {
    for (let i = 0; i < 2000; i++) {
      const c: Oklch = { l: rnd(), c: rnd() * 0.4, h: rnd() * 360 };
      const f = toGamut(c);
      expect(inGamut(f)).toBe(true);
      expect(f.l).toBe(c.l);
      expect(f.h).toBe(c.h);
      expect(f.c).toBeLessThanOrEqual(c.c);
    }
  });

  it('reaches the ratio whenever it is reachable, without touching hue', () => {
    for (let i = 0; i < 2000; i++) {
      const c: Oklch = { l: rnd(), c: rnd() * 0.2, h: rnd() * 360 };
      const bg = toGamut({ l: rnd(), c: rnd() * 0.2, h: rnd() * 360 });
      const f = ensureContrast(c, [bg], 4.5);
      expect(contrast(f, bg)).toBeGreaterThanOrEqual(4.5);
      expect(f.h).toBe(c.h);
    }
  });

  it('leaves a color alone when it already passes', () => {
    const c: Oklch = { l: 0.3, c: 0.05, h: 200 };
    expect(ensureContrast(c, [{ l: 1, c: 0, h: 0 }], 4.5)).toEqual(c);
  });
});
