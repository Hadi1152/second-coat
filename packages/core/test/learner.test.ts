import { describe, expect, it } from 'vitest';
import { createLearner, random, startsFor, visiblyDifferent } from '../src/index.js';
import { simulate } from '../../../research/simulate.js';

const starts = startsFor('light');

describe('learner', () => {
  it('beats at least 95% of random palettes with 10% slips (median)', () => {
    const r = simulate({ users: 150, slips: 0.1 });
    expect(r.median).toBeGreaterThanOrEqual(0.95);
  }, 60_000);

  it('still learns when the user often answers "neither"', () => {
    const r = simulate({ users: 100, slips: 0.1, neitherBeyond: 0.5 });
    expect(r.neither).toBeGreaterThan(0.5);
    expect(r.median).toBeGreaterThanOrEqual(0.95);
  }, 60_000);

  it('starts from the hand-picked tastes', () => {
    for (let seed = 0; seed < 20; seed++) {
      const [a, b] = createLearner({ mode: 'light', starts, seed }).nextPair();
      expect(starts).toContainEqual(a);
      expect(starts).toContainEqual(b);
    }
  });

  it('never shows a pair the eye cannot tell apart', () => {
    const rnd = random(5);
    for (let seed = 0; seed < 25; seed++) {
      const l = createLearner({ mode: 'dark', starts: startsFor('dark'), seed });
      for (let i = 0; i < 14; i++) {
        const [a, b] = l.nextPair();
        expect(visiblyDifferent(a, b, 'dark')).toBe(true);
        l.choose(rnd() < 0.5 ? 1 : 2);
      }
    }
  }, 60_000);

  it('keeps a locked brand color out of every question', () => {
    const accent = { l: 0.5, c: 0.17, h: 264 };
    for (let seed = 0; seed < 10; seed++) {
      const l = createLearner({ mode: 'light', starts, seed, lock: { accent } });
      for (let i = 0; i < 7; i++) {
        const [a, b] = l.nextPair();
        expect([a.hue, a.chroma, a.lightness]).toEqual([b.hue, b.chroma, b.lightness]);
        expect(visiblyDifferent(a, b, 'light', { accent })).toBe(true);
        l.choose(a.warmth > b.warmth ? 1 : 2);
      }
      expect(l.estimate().taste.warmth).toBeGreaterThan(0.6);
    }
  });

  it('undo restores the exact pair and estimate', () => {
    const l = createLearner({ mode: 'light', starts, seed: 3 });
    l.choose(1);
    l.choose(0);
    const before = [l.nextPair(), l.estimate(), l.round];
    l.choose(2);
    l.choose(1);
    l.undo();
    l.undo();
    expect([l.nextPair(), l.estimate(), l.round]).toEqual(before);
    for (let i = 0; i < 5; i++) l.undo();
    expect(l.round).toBe(0);
  });

  it('same seed gives the same session', () => {
    const run = (): unknown => {
      const l = createLearner({ mode: 'light', starts, seed: 9 });
      for (const a of [1, 2, 0, 1] as const) l.choose(a);
      return l.nextPair();
    };
    expect(run()).toEqual(run());
  });

  it('gets more confident, and offers finalists that differ', () => {
    const l = createLearner({ mode: 'light', starts, seed: 4 });
    expect(l.estimate().confidence).toBeLessThan(0.1);
    const target = 0.6;
    for (let i = 0; i < 12; i++) {
      const [a, b] = l.nextPair();
      const d = (h: number): number => Math.min(Math.abs(h - target), 1 - Math.abs(h - target));
      l.choose(d(a.hue) < d(b.hue) ? 1 : 2);
    }
    expect(l.estimate().confidence).toBeGreaterThan(0.35);
    const f = l.finalists(3);
    expect(f).toHaveLength(3);
    expect(visiblyDifferent(f[1]!, f[2]!, 'light')).toBe(true);
  });

  it('computes a round well under 50 ms', () => {
    const l = createLearner({ mode: 'light', starts, seed: 6 });
    l.choose(1);
    const t = performance.now();
    for (let i = 0; i < 10; i++) l.choose(i % 2 ? 1 : 2);
    expect((performance.now() - t) / 10).toBeLessThan(50);
  });
});
