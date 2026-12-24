import { describe, expect, it } from 'vitest';
import { contrast, deltaE, hueDelta, ideas, keepContrast, random, readTune, refit, toPalette, toTaste, tune, type Axis, type Mode, type Palette } from '../src/index.js';

const rnd = random(11);
const page = (mode: Mode): Palette => toPalette(toTaste(Array.from({ length: 6 }, rnd)), mode);
const readable = (p: Palette, own: Palette, what: string): void => {
  for (const bg of ['ground', 'surface'] as const) {
    for (const r of ['ink', 'muted'] as const) expect(contrast(p[r], p[bg]), `${what} ${r}`).toBeGreaterThanOrEqual(keepContrast(contrast(own[r], own[bg])) - 0.05);
    for (const r of ['accent', 'accent2'] as const) expect(contrast(p[r], p[bg]), `${what} ${r}`).toBeGreaterThanOrEqual(Math.min(4.5, contrast(own[r], own[bg])) - 0.1);
  }
  expect(contrast(p.accentInk, p.accent), what).toBeGreaterThanOrEqual(4.45);
};

describe('sliders', () => {
  it('stay readable at any position, 300 pages with 12 moves each', () => {
    for (let i = 0; i < 300; i++) {
      const mode: Mode = i % 2 ? 'light' : 'dark';
      const own = page(mode);
      let p = own;
      for (let k = 0; k < 12; k++) {
        const axis = (['hue', 'power', 'warmth', 'depth', 'second'] as Axis[])[Math.floor(rnd() * 5)]!;
        const v = axis === 'hue' || axis === 'second' ? rnd() * 360 : axis === 'power' ? rnd() : rnd() * 2 - 1;
        p = tune(p, axis, v, own, mode);
        readable(p, own, `${mode} ${axis} ${v}`);
      }
    }
  });
  it('land where the thumb is, and touch nothing else', () => {
    const own = page('dark');
    const p = tune(own, 'hue', 200, own, 'dark');
    expect(Math.abs(hueDelta(readTune(p, own, 'dark').hue, 200))).toBeLessThan(4);
    expect(p.ground).toEqual(own.ground);
    expect(deltaE(tune(p, 'warmth', 1, own, 'dark').accent, p.accent)).toBeLessThan(0.03);
  });
});

describe('ideas', () => {
  it('freedom decides how far they go', () => {
    for (let i = 0; i < 20; i++) {
      const mode: Mode = i % 2 ? 'light' : 'dark';
      const own = page(mode);
      const far = (freedom: number): number => {
        const all = ideas({ own, mode, around: own, freedom, batch: 1 });
        expect(all.length).toBeGreaterThanOrEqual(6);
        all.forEach((p) => readable(p, own, `idea ${freedom}`));
        return Math.max(...all.map((p) => Math.abs(hueDelta(own.accent.h, p.accent.h))));
      };
      expect(far(0)).toBeLessThan(45);
      expect(far(1)).toBeGreaterThan(90);
    }
  });
  it('another batch is another set, the same batch is the same', () => {
    const own = page('light');
    const at = (batch: number) => ideas({ own, mode: 'light', around: own, freedom: 0.5, batch });
    expect(at(1)).toEqual(at(1));
    expect(at(1)).not.toEqual(at(2));
  });
});

it('a palette goes to another page without changing how light that page is', () => {
  const [a, b] = [page('dark'), page('dark')];
  const p = refit(tune(a, 'hue', 40, a, 'dark'), a, b);
  expect(Math.abs(p.ground.l - b.ground.l)).toBeLessThan(0.01);
  expect(Math.abs(hueDelta(p.accent.h, 40))).toBeLessThan(6);
  readable(p, b, 'refit');
});
