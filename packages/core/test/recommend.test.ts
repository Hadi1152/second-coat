import { describe, expect, it } from 'vitest';
import {
  contrast, deltaE, fitPalette, fromHex, hasSecond, hueDelta, keepContrast, MAX_GROUND_CHROMA, random, recommend, toPalette, toTaste,
  type Mode, type Palette,
} from '../src/index.js';

const rnd = random(21);
const any = () => toTaste(Array.from({ length: 6 }, rnd));
const night: Palette = {
  ...toPalette(any(), 'dark'),
  ground: fromHex('#0b0f18'), surface: fromHex('#141a26'), line: fromHex('#263042'), ink: fromHex('#e9eef7'), muted: fromHex('#9aa6bc'),
  accent: fromHex('#5fd3ff'), accent2: fromHex('#8f6bff'), accentInk: fromHex('#0b1220'), danger: fromHex('#c2412d'),
};

describe('fitting a taste to a page', () => {
  it.each<Mode>(['light', 'dark'])('%s: depth stays, text keeps its strength, 5,000 pairs', (mode) => {
    for (let i = 0; i < 5000; i++) {
      const own = toPalette(any(), mode);
      const p = fitPalette(any(), own, mode);
      expect(Math.abs(p.ground.l - own.ground.l)).toBeLessThan(0.02);
      expect(p.surface.l).toBe(own.surface.l);
      expect(Math.max(p.ground.c, p.surface.c)).toBeLessThanOrEqual(MAX_GROUND_CHROMA + 1e-9);
      for (const role of ['ink', 'muted', 'accent', 'accent2'] as const) {
        for (const bg of ['ground', 'surface'] as const) {
          const had = contrast(own[role], own[bg]);
          expect(contrast(p[role], p[bg]), `${role} on ${bg}, had ${had}`).toBeGreaterThanOrEqual(keepContrast(had) - 0.01);
        }
      }
      expect(contrast(p.accentInk, p.accent)).toBeGreaterThanOrEqual(4.4);
      expect([p.success, p.warning, p.danger]).toEqual([own.success, own.warning, own.danger]);
    }
  }, 60_000);

  it('two brand colors stay two', () => {
    for (let i = 0; i < 1000; i++) {
      const p = fitPalette({ ...any(), chroma: 0.3 + rnd() * 0.7 }, night, 'dark');
      expect(hasSecond(p)).toBe(true);
      expect(Math.abs(hueDelta(p.accent.h, p.accent2.h))).toBeGreaterThan(25);
    }
  });
});

describe('suggestions', () => {
  const logo = [{ h: 225, share: 0.5 }, { h: 285, share: 0.3 }, { h: 65, share: 0.05 }];

  it('come from the logo when there is one', () => {
    const keys = recommend({ own: night, mode: 'dark', logo }).map((x) => x.key);
    expect(keys).toHaveLength(5);
    expect(keys).toContain('logo');
    expect(keys).toContain('logoWarm');
    expect(keys).toContain('calm');
  });

  it('are always several, different, and never look like an error', () => {
    for (let i = 0; i < 1500; i++) {
      const mode: Mode = i % 2 ? 'light' : 'dark';
      const own = toPalette(any(), mode);
      const list = recommend({ own, mode, ...(i % 3 ? {} : { logo: [{ h: rnd() * 360, share: 0.6 }, { h: rnd() * 360, share: 0.2 }] }) });
      expect(list.length).toBeGreaterThanOrEqual(4);
      expect(new Set(list.map((x) => x.key)).size).toBe(list.length);
      list.forEach((a, k) => list.slice(k + 1).forEach((b) => {
        expect(deltaE(a.palette.accent, b.palette.accent) + deltaE(a.palette.ground, b.palette.ground) + deltaE(a.palette.accent2, b.palette.accent2)).toBeGreaterThan(0.04);
      }));
    }
  });

  it('are the same every time for the same page', () => {
    expect(recommend({ own: night, mode: 'dark', logo })).toEqual(recommend({ own: night, mode: 'dark', logo }));
  });
});
