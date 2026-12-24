import { readFileSync } from 'node:fs';
import { parse, wcagContrast } from 'culori';
import { describe, expect, it } from 'vitest';
import {
  chromaCeiling, deltaE, fromHex, hueDelta, inGamut, MAX_GROUND_CHROMA, random, SECOND_COLOR_FROM,
  STARTING_POINTS, toCss, toHex, toPalette, toTaste, type Mode, type Palette, type Taste,
} from '../src/index.js';

const rnd = random(2);
const anyTaste = (): Taste => toTaste(Array.from({ length: 6 }, () => rnd()));

/** Every rule of spec 6.5, checked with culori on the exact text we write out. */
function broken(p: Palette, t: Taste): string[] {
  const out: string[] = [];
  for (const write of [toHex, toCss]) {
    const v = Object.fromEntries(Object.entries(p).map(([k, c]) => [k, write(c)])) as Record<keyof Palette, string>;
    const need = (a: keyof Palette, b: keyof Palette, min: number): void => {
      const got = wcagContrast(parse(v[a])!, parse(v[b])!);
      if (got < min) out.push(`${write.name} ${a} on ${b}: ${got.toFixed(3)} < ${min}`);
    };
    for (const bg of ['ground', 'surface'] as const) {
      need('ink', bg, 7);
      need('muted', bg, 4.5); // also drawn as field borders and icons, which need 3
      need('accent', bg, 4.5); // links, focus ring
      need('accent2', bg, 4.5);
      need('success', bg, 4.5);
      need('warning', bg, 4.5);
      need('danger', bg, 4.5);
    }
    need('accentInk', 'accent', 4.5);
  }
  for (const bg of ['ground', 'surface'] as const) {
    if (p[bg].c > MAX_GROUND_CHROMA) out.push(`${bg} chroma ${p[bg].c}`);
  }
  for (const [k, c] of Object.entries(p)) if (!inGamut(c)) out.push(`${k} outside sRGB`);
  if (p.accent.c > chromaCeiling(p.accent.h) + 1e-6) out.push('accent above its ceiling');
  if (t.second <= SECOND_COLOR_FROM && p.accent2 !== p.accent) out.push('unexpected second color');
  return out;
}

describe.each<Mode>(['light', 'dark'])('10,000 random tastes, %s', (mode) => {
  it('never break a rule', () => {
    for (let i = 0; i < 10_000; i++) {
      const t = anyTaste();
      const p = toPalette(t, mode);
      const problems = broken(p, t);
      if (problems.length) expect.fail(`${JSON.stringify(t)}\n${problems.join('\n')}`);
      if (Math.abs(hueDelta(p.accent.h, t.hue * 360)) > 1e-6) expect.fail('hue moved');
    }
  }, 120_000);

  it('cards always stand off the page', () => {
    for (let i = 0; i < 1000; i++) {
      const p = toPalette(anyTaste(), mode);
      expect(p.surface.l - p.ground.l).toBeGreaterThan(0.01);
    }
  });
});

describe('palette', () => {
  it('is continuous: a small step in taste is a small step on screen', () => {
    for (let i = 0; i < 2000; i++) {
      const mode: Mode = i % 2 ? 'light' : 'dark';
      const t = anyTaste();
      if (Math.abs(t.second - SECOND_COLOR_FROM) < 0.01) continue;
      const u = { ...t, warmth: Math.min(1, t.warmth + 0.004), hue: (t.hue + 0.004) % 1, chroma: Math.min(1, t.chroma + 0.004) };
      const [a, b] = [toPalette(t, mode), toPalette(u, mode)];
      expect(deltaE(a.accent, b.accent)).toBeLessThan(0.03);
      expect(deltaE(a.ground, b.ground)).toBeLessThan(0.005);
    }
  });

  it('keeps a locked brand color, moving only its lightness when unreadable', () => {
    const readable = { l: 0.5, c: 0.15, h: 264 };
    expect(toPalette(anyTaste(), 'light', { accent: readable }).accent).toMatchObject(readable);
    const pale = { l: 0.9, c: 0.1, h: 100 };
    const p = toPalette(anyTaste(), 'light', { accent: pale }).accent;
    expect(p.h).toBe(100);
    expect(p.l).toBeLessThan(0.9);
  });

  it('still shows the 24 starting points the way they were approved by eye', () => {
    const approved = JSON.parse(
      readFileSync(new URL('../../../research/starting-points/approved.json', import.meta.url), 'utf8'),
    ) as { id: string; mode: Mode; c: Record<keyof Palette, string> }[];
    for (const a of approved) {
      const now = toPalette(STARTING_POINTS.find((s) => s.id === a.id)!.taste, a.mode);
      for (const [role, hex] of Object.entries(a.c)) {
        expect(deltaE(now[role as keyof Palette], fromHex(hex)), `${a.id} ${role}`).toBeLessThan(0.02);
      }
    }
  });

  it('ships 24 starting points, none of which look alike', () => {
    for (const mode of ['light', 'dark'] as const) {
      const all = STARTING_POINTS.filter((s) => s.mode === mode).map((s) => toPalette(s.taste, mode));
      expect(all).toHaveLength(12);
      all.forEach((a, i) => all.slice(i + 1).forEach((b) => {
        expect(deltaE(a.accent, b.accent) + deltaE(a.ground, b.ground)).toBeGreaterThan(0.03);
      }));
    }
  });
});
