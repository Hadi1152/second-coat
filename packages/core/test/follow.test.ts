import { describe, expect, it } from 'vitest';
import {
  contrast, deltaE, follow, fromHex, hueDelta, keepContrast, random, recolor, toPalette, toTaste,
  type FollowInput, type Mode, type Palette,
} from '../src/index.js';

const rnd = random(5);
const any = () => toTaste(Array.from({ length: 6 }, rnd));
const night: Palette = {
  ...toPalette(any(), 'dark'),
  ground: fromHex('#0b0f18'), surface: fromHex('#141a26'), line: fromHex('#263042'), ink: fromHex('#e9eef7'), muted: fromHex('#9aa6bc'),
  accent: fromHex('#5fd3ff'), accent2: fromHex('#8f6bff'), accentInk: fromHex('#0b1220'), danger: fromHex('#c2412d'),
};
const of = (input: Partial<FollowInput> & { color: FollowInput['color'] }) =>
  Object.fromEntries(follow({ own: night, mode: 'dark', kind: 'background', role: 'accent', ...input }).map((f) => [f.key, f.palette])) as Record<string, Palette>;
const looks = (a: Palette, b: Palette): number =>
  deltaE(a.accent, b.accent) + deltaE(a.accent2, b.accent2) + 2 * deltaE(a.ground, b.ground);

describe('the page follows one color', () => {
  it('a button: same hue, the other side, or silence around it', () => {
    const orange = fromHex('#e8613c');
    const { family, pair, star } = of({ color: orange });
    expect(Math.abs(hueDelta(family!.ground.h, orange.h))).toBeLessThan(2);
    expect(Math.abs(hueDelta(family!.accent2.h, orange.h))).toBeLessThan(40);
    expect(Math.abs(hueDelta(pair!.accent2.h, orange.h))).toBeGreaterThan(100);
    expect(star!.accent2.c).toBeLessThan(0.02);
    expect(star!.ground.c).toBeLessThan(0.003);
  });

  it('blue does not drift to violet', () => {
    for (const hex of ['#2b5f9e', '#1d4ed8', '#2f6fe8']) {
      const h = of({ color: fromHex(hex) }).family!.accent2.h;
      expect(h > 268 && h < 312, `${hex} ${h}`).toBe(false);
    }
  });

  it('a gray has ways of its own', () => {
    expect(follow({ own: night, mode: 'dark', kind: 'background', role: 'accent', color: fromHex('#ffffff') }).map((f) => f.key)).toEqual(['mono', 'keep', 'spark']);
  });

  it('always three, different from each other', () => {
    for (let i = 0; i < 400; i++) {
      const mode: Mode = i % 2 ? 'light' : 'dark';
      const color = { l: 0.35 + rnd() * 0.45, c: 0.05 + rnd() * 0.1, h: rnd() * 360 };
      const ways = follow({ own: toPalette(any(), mode), mode, color, kind: 'background', role: null });
      expect(ways).toHaveLength(3);
      for (const [a, b] of [[0, 1], [0, 2], [1, 2]] as const) expect(looks(ways[a]!.palette, ways[b]!.palette), `${ways[a]!.key} ${ways[b]!.key} ${JSON.stringify(color)}`).toBeGreaterThan(0.04);
    }
  });

  it('depth and contrast stay, 3,000 palettes', () => {
    for (let i = 0; i < 1000; i++) {
      const mode: Mode = i % 2 ? 'light' : 'dark';
      const own = toPalette(any(), mode);
      const color = { l: 0.2 + rnd() * 0.7, c: rnd() * 0.15, h: rnd() * 360 };
      for (const { palette: p } of follow({ own, mode, color, kind: 'text', role: null })) {
        expect(Math.abs(p.ground.l - own.ground.l)).toBeLessThan(0.02);
        for (const role of ['ink', 'muted'] as const) for (const bg of ['ground', 'surface'] as const) {
          expect(contrast(p[role], p[bg])).toBeGreaterThanOrEqual(keepContrast(contrast(own[role], own[bg])) - 0.25);
        }
      }
    }
  });

  it('a page turned from dark to light gets dark text and light cards', () => {
    for (const { palette: p } of follow({ own: night, mode: 'dark', kind: 'background', role: 'ground', color: fromHex('#f6f1e7') })) {
      expect(p.ground.l).toBeGreaterThan(0.9);
      expect(p.surface.l).toBeGreaterThan(0.9);
      expect(contrast(p.ink, p.ground)).toBeGreaterThanOrEqual(6.9);
      expect(contrast(p.muted, p.surface)).toBeGreaterThanOrEqual(4.4);
      expect(contrast(p.accent, p.ground)).toBeGreaterThanOrEqual(4.4);
    }
  });

  it('between two opposite brand colors there is no third one', () => {
    const { pair } = of({ color: fromHex('#e8613c') });
    for (const hex of ['#5fd3ff', '#59a8ff', '#5b8cff', '#7a78ff', '#8f6bff']) {
      const c = recolor(fromHex(hex), 'accent', night, pair!);
      const off = Math.min(...[pair!.accent, pair!.accent2].map((x) => Math.abs(hueDelta(x.h, c.h))));
      expect(off, hex).toBeLessThan(35);
    }
  });
});
