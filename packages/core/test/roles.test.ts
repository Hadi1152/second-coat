import { describe, expect, it } from 'vitest';
import {
  classify, deltaE, fromHex, recolor, toHex, toPalette,
  type ColorUse, type Taste,
} from '../src/index.js';

const use = (id: string, hex: string, rest: Omit<ColorUse, 'id' | 'color'> = {}): ColorUse => ({
  id, color: fromHex(hex), ...rest,
});

const page: ColorUse[] = [
  use('page', '#ffffff', { backgroundArea: 0.7 }),
  use('card', '#f5f6f8', { backgroundArea: 0.2 }),
  use('text', '#111827', { text: 120 }),
  use('sub', '#6b7280', { text: 40 }),
  use('rule', '#e5e7eb', { border: 30 }),
  use('cta', '#2563eb', { interactive: 6 }),
  use('cta-text', '#fefefe', { onInteractive: 6 }),
  use('promo', '#ca8a04', { interactive: 2 }),
  use('delete', '#dc2626', { interactive: 2 }),
  use('bad', '#e11d48', { names: ['color-error-500'], text: 3 }),
  use('good', '#16a34a', { names: ['good'], text: 3 }),
  use('goods', '#0d9488', { names: ['goods-tag'], text: 1 }),
  use('s1', '#0ea5e9', { siblingGroup: 'tr>i', backgroundArea: 0.001 }),
  use('s2', '#a855f7', { siblingGroup: 'tr>i', backgroundArea: 0.001 }),
  use('s3', '#f59e0b', { siblingGroup: 'tr>i', backgroundArea: 0.001 }),
];

describe('roles', () => {
  it('reads a typical page', () => {
    const got = Object.fromEntries([...classify(page)].map(([k, v]) => [k, v.role]));
    expect(got).toEqual({
      page: 'ground', card: 'surface', text: 'ink', sub: 'muted', rule: 'line',
      cta: 'accent', 'cta-text': 'accentInk', promo: 'accent2', delete: null,
      bad: 'danger', good: 'success', goods: null,
      s1: 'data', s2: 'data', s3: 'data',
    });
  });

  it('works on a dark page too', () => {
    const got = classify([
      use('bg', '#0b0d10', { backgroundArea: 0.8 }),
      use('fg', '#e8eaed', { text: 50 }),
      use('dim', '#8b9199', { text: 60 }),
    ]);
    expect(got.get('fg')!.role).toBe('ink');
    expect(got.get('dim')!.role).toBe('muted');
  });

  it('pale washes follow the brand or keep their meaning, and gradients move as one', () => {
    const got = classify([
      use('bg', '#ffffff', { backgroundArea: 0.9 }), use('ink', '#111111', { text: 9 }),
      use('brand', '#4f46e5', { interactive: 5 }), use('indigo-50', '#eef2ff', { backgroundArea: 0.01 }),
      use('green-100', '#dcfce7', { backgroundArea: 0.01 }), use('pink-end', '#ec4899', { blendsWith: ['brand'] }),
      use('slate-100', '#f1f5f9', { backgroundArea: 0.05 }),
    ]);
    const role = (id: string): unknown => got.get(id)!.role;
    expect([role('indigo-50'), role('green-100'), role('pink-end'), role('slate-100')]).toEqual(['accent', null, 'accent2', 'surface']);
  });

  it('a variable with a different hue on every row is data, even on links', () => {
    const row = (id: string, hex: string) => use(id, hex, { names: ['lt'], text: 1, interactive: 1 });
    const got = classify([
      use('bg', '#0b0f18', { backgroundArea: 0.9 }), use('brand', '#5fd3ff', { interactive: 6, names: ['sky'] }),
      row('a', '#7fb0ff'), row('b', '#e0a36a'), row('c', '#a98bff'), row('d', '#3ccfbf'),
    ]);
    expect(['a', 'b', 'c', 'd'].map((x) => got.get(x)!.role)).toEqual(['data', 'data', 'data', 'data']);
    expect(got.get('brand')!.role).toBe('accent');
  });

  it('a gray border that turns violet on hover does not make violet gray', () => {
    const got = classify([
      use('bg', '#0b0f18', { backgroundArea: 0.9 }), use('edge', '#263042', { border: 9 }),
      use('sky', '#5fd3ff', { interactive: 6 }), use('blue', '#5b9bff', { interactive: 2 }),
      use('violet', '#8f6bff', { like: 'edge' }),
    ]);
    expect(got.get('violet')!.role).toBe('accent2');
  });

  it('two colored siblings are not enough to call it data', () => {
    const got = classify([
      use('a', '#0ea5e9', { siblingGroup: 'x' }),
      use('b', '#a855f7', { siblingGroup: 'x' }),
    ]);
    expect(got.get('a')).toEqual({ role: null, because: 'unsure' });
  });
});

const taste = (hue: number): Taste => ({ hue, chroma: 0.6, lightness: 0.5, warmth: 0.6, ground: 0.4, second: 0 });
const source = toPalette(taste(0.7), 'light');
const target = toPalette(taste(0.45), 'light');

describe('recolor', () => {
  it('moves an anchor exactly onto the new anchor', () => {
    for (const role of ['ground', 'surface', 'line', 'ink', 'muted', 'accent'] as const) {
      expect(deltaE(recolor(source[role], role, source, target), target[role])).toBeLessThan(0.002);
    }
  });

  it('keeps hover steps and transparency', () => {
    const hover = { ...source.accent, l: source.accent.l - 0.06, alpha: 0.4 };
    const out = recolor(hover, 'accent', source, target);
    expect(out.l).toBeCloseTo(target.accent.l - 0.06, 5);
    expect(out.h).toBe(target.accent.h);
    expect(out.alpha).toBe(0.4);
  });

  it('turns neighbouring brand colors together: a gradient stays a gradient', () => {
    const own = { ...source, accent: fromHex('#5fd3ff'), accent2: fromHex('#8f6bff') };
    const to = { ...source, accent: { l: 0.8, c: 0.12, h: 70 }, accent2: { l: 0.65, c: 0.16, h: 140 } };
    const a = recolor(own.accent, 'accent', own, to);
    const b = recolor(own.accent2, 'accent2', own, to);
    expect([a.h, b.h].map(Math.round)).toEqual([70, 140]);
    expect(recolor(fromHex('#5b9bff'), 'accent', own, to).h).toBeGreaterThan(90);
  });

  it('does not touch status colors', () => {
    expect(toHex(recolor(fromHex('#dc2626'), 'danger', source, target))).toBe('#dc2626');
  });
});
