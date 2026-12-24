import { deltaE, wrapHue } from './color.js';
import { toPalette, type Mode, type Palette, type PaletteOptions, type Taste } from './palette.js';

/** 1 = first, 2 = second, 0 = neither. */
export type Answer = 1 | 2 | 0;

export interface Learner {
  /** The pair to show now. Stable until the next `choose` or `undo`. */
  nextPair(): [Taste, Taste];
  choose(answer: Answer): void;
  undo(): void;
  estimate(): { taste: Taste; confidence: number };
  /** The estimate, then close variations of it that still look different. */
  finalists(count: number): Taste[];
  /** Answers given so far. */
  readonly round: number;
}

export interface LearnerOptions {
  mode: Mode;
  /** Hand-picked tastes used for the first pair, so it never starts from noise. */
  starts?: readonly Taste[];
  /** Keeps the brand color. Hue, chroma and lightness are then no longer asked about. */
  lock?: PaletteOptions;
  /** How a taste looks here. Defaults to a full palette for the mode. */
  paint?: (t: Taste) => Palette;
  /** Refine this taste instead of searching everywhere. */
  around?: Taste;
  /** Same seed, same session. */
  seed?: number;
  /** Assumed chance that an answer was a slip. */
  slip?: number;
}

const AXES = ['hue', 'chroma', 'lightness', 'warmth', 'ground', 'second'] as const;
const D = AXES.length;
/** How much each axis counts in the distance between two tastes. */
const WEIGHTS = [1.6, 0.9, 0.6, 0.8, 0.7, 0.5];
const W2 = WEIGHTS.map((w) => w * w);

const PARTICLES = 3000;
const CANDIDATES = 140;
const PAIRS = 160;
const PROBES = 400;
const BETA = 14;
/** Pairs closer than this in both main color and background look the same (delta E OK). */
export const MIN_VISIBLE = 0.03;

export const toVector = (t: Taste): number[] => AXES.map((k) => t[k]);
export const toTaste = (v: ArrayLike<number>): Taste =>
  Object.fromEntries(AXES.map((k, i) => [k, v[i]!])) as unknown as Taste;

/**
 * How many rounds to plan. "Neither" teaches less than a choice, so each one buys an extra
 * round, up to `MAX_EXTRA`. A locked brand color leaves three axes to learn instead of six.
 */
export const ROUNDS = 12;
export const ROUNDS_LOCKED = 7;
/** Refining a suggestion starts close to the goal. */
export const ROUNDS_REFINE = 6;
export const MAX_EXTRA = 6;
export const plannedRounds = (neither: number, base = ROUNDS): number => base + Math.min(MAX_EXTRA, neither);

/** Small fast seeded generator (mulberry32). */
export function random(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Weighted squared distance between row i of A and row j of B. Hue wraps around. */
function dist2(A: Float64Array, i: number, B: Float64Array, j: number): number {
  const a = i * D;
  const b = j * D;
  let h = Math.abs(A[a]! - B[b]!);
  if (h > 0.5) h = 1 - h;
  let sum = 4 * h * h * W2[0]!;
  for (let k = 1; k < D; k++) {
    const d = A[a + k]! - B[b + k]!;
    sum += d * d * W2[k]!;
  }
  return sum;
}

const entropy = (q: number): number =>
  -(q * Math.log(q + 1e-9) + (1 - q) * Math.log(1 - q + 1e-9));

/** With the brand color locked, a clearly different second color is worth a question too. */
const SECOND_VISIBLE = 0.08;

/** Can a person tell these two apart at a glance? */
export function visiblyDifferent(
  a: Taste, b: Taste, mode: Mode, lock?: PaletteOptions,
  paint: (t: Taste) => Palette = (t) => toPalette(t, mode, lock),
): boolean {
  const p = paint(a);
  const q = paint(b);
  return (
    deltaE(p.accent, q.accent) >= MIN_VISIBLE ||
    deltaE(p.ground, q.ground) >= MIN_VISIBLE ||
    (lock?.accent !== undefined && deltaE(p.accent2, q.accent2) >= SECOND_VISIBLE)
  );
}

interface State {
  P: Float64Array;
  w: Float64Array;
  pair: [Float64Array, Float64Array];
}

export function createLearner(options: LearnerOptions): Learner {
  const { mode, starts = [], lock, slip = 0.04, paint, around } = options;
  const rnd = random(options.seed ?? Math.floor(Math.random() * 2 ** 32));
  const gauss = (): number =>
    Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());

  /** Axes 0-2 describe the brand color. When it is locked they are pinned to one value. */
  const pinned = lock?.accent ? [wrapHue(lock.accent.h) / 360, 0.5, 0.5] : [];
  const pin = (A: Float64Array): Float64Array => {
    if (pinned.length) for (let i = 0; i < A.length; i++) if (i % D < 3) A[i] = pinned[i % D]!;
    return A;
  };

  /** Close enough to stay in the same family, wide enough to be worth comparing. */
  const nearby = (t: Taste): Float64Array => {
    const c = toVector(t);
    return Float64Array.from({ length: PARTICLES * D }, (_, i) => {
      const k = i % D;
      const v = c[k]! + gauss() * (k === 0 ? 0.045 : 0.17);
      return k === 0 ? v - Math.floor(v) : Math.min(1, Math.max(0, v));
    });
  };
  let P: Float64Array = pin(around ? nearby(around) : Float64Array.from({ length: PARTICLES * D }, rnd));
  let w: Float64Array = new Float64Array(PARTICLES).fill(1 / PARTICLES);
  const history: State[] = [];

  /** Draw n rows by weight, then nudge each by a little noise. */
  const draw = (n: number, noise: number): Float64Array => {
    const cum = new Float64Array(PARTICLES);
    let sum = 0;
    for (let i = 0; i < PARTICLES; i++) cum[i] = sum += w[i]!;
    const out = new Float64Array(n * D);
    for (let r = 0; r < n; r++) {
      const x = rnd() * sum;
      let lo = 0;
      let hi = PARTICLES - 1;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (cum[mid]! < x) lo = mid + 1;
        else hi = mid;
      }
      for (let k = 0; k < D; k++) {
        let v = P[lo * D + k]!;
        if (noise > 0) {
          v += gauss() * noise;
          v = k === 0 ? v - Math.floor(v) : Math.min(1, Math.max(0, v));
        }
        out[r * D + k] = v;
      }
    }
    return pin(out);
  };

  const row = (A: Float64Array, i: number): Float64Array => A.slice(i * D, i * D + D);

  /** Pick the pair whose answer would teach us the most. */
  const findPair = (): [Float64Array, Float64Array] => {
    const first = history.length === 0 && starts.length >= 2;
    const C = first ? pin(Float64Array.from(starts.flatMap(toVector))) : draw(CANDIDATES, 0.03);
    const n = C.length / D;
    const S = draw(PROBES, 0);

    // Distance of every probe to every candidate, once.
    const dist = new Float64Array(PROBES * n);
    for (let s = 0; s < PROBES; s++) for (let c = 0; c < n; c++) dist[s * n + c] = dist2(S, s, C, c);

    const ranked: { a: number; b: number; gain: number }[] = [];
    for (let i = 0; i < PAIRS; i++) {
      const a = Math.floor(rnd() * n);
      const b = Math.floor(rnd() * n);
      if (a === b) continue;
      let mean = 0;
      let noise = 0;
      for (let s = 0; s < PROBES; s++) {
        const p = 1 / (1 + Math.exp(-BETA * (dist[s * n + b]! - dist[s * n + a]!)));
        mean += p;
        noise += entropy(p);
      }
      ranked.push({ a, b, gain: entropy(mean / PROBES) - noise / PROBES });
    }
    ranked.sort((x, y) => y.gain - x.gain);
    const best =
      ranked.find((r) => visiblyDifferent(toTaste(row(C, r.a)), toTaste(row(C, r.b)), mode, lock, paint)) ??
      ranked[0]!;
    // a and b were drawn at random, so neither side is favored.
    return [row(C, best.a), row(C, best.b)];
  };

  let pair = findPair();

  const mean = (): Taste => {
    let x = 0;
    let y = 0;
    const m = new Float64Array(D);
    for (let i = 0; i < PARTICLES; i++) {
      const wi = w[i]!;
      const angle = 2 * Math.PI * P[i * D]!;
      x += wi * Math.cos(angle);
      y += wi * Math.sin(angle);
      for (let k = 1; k < D; k++) m[k]! += wi * P[i * D + k]!;
    }
    const h = Math.atan2(y, x) / (2 * Math.PI);
    m[0] = h - Math.floor(h);
    return toTaste(m);
  };

  /** Average squared distance to the estimate. */
  const spread = (): number => {
    const m = Float64Array.from(toVector(mean()));
    let s = 0;
    for (let i = 0; i < PARTICLES; i++) s += w[i]! * dist2(P, i, m, 0);
    return s;
  };
  const spreadAtStart = spread();

  return {
    get round() {
      return history.length;
    },
    nextPair: () => [toTaste(pair[0]), toTaste(pair[1])],

    choose(answer) {
      history.push({ P, w, pair });
      const [a, b] = pair;
      const next = new Float64Array(PARTICLES);
      let total = 0;
      for (let i = 0; i < PARTICLES; i++) {
        const da = dist2(P, i, a, 0);
        const db = dist2(P, i, b, 0);
        let like: number;
        if (answer === 0) {
          // "Neither" pushes down tastes that sit close to either of the two.
          const near = Math.min(da, db);
          like = near / (near + 0.12);
        } else {
          like = 1 / (1 + Math.exp(-BETA * (answer === 1 ? db - da : da - db)));
        }
        total += next[i] = w[i]! * (like * (1 - 2 * slip) + slip);
      }
      let sq = 0;
      for (let i = 0; i < PARTICLES; i++) {
        next[i]! /= total;
        sq += next[i]! ** 2;
      }
      w = next;
      // Too few tastes carry all the weight: redistribute with a small shift.
      if (1 / sq < PARTICLES / 3) {
        P = draw(PARTICLES, 0.035);
        w = new Float64Array(PARTICLES).fill(1 / PARTICLES);
      }
      pair = findPair();
    },

    undo() {
      const last = history.pop();
      if (last) ({ P, w, pair } = last);
    },

    estimate() {
      return { taste: mean(), confidence: Math.min(1, Math.max(0, 1 - Math.sqrt(spread() / spreadAtStart))) };
    },

    finalists(count) {
      const picked = [mean()];
      const pool = draw(240, 0);
      const center = Float64Array.from(toVector(picked[0]!));
      const order = Array.from({ length: 240 }, (_, i) => i).sort(
        (i, j) => dist2(pool, i, center, 0) - dist2(pool, j, center, 0),
      );
      for (const i of order) {
        if (picked.length >= count) break;
        const t = toTaste(row(pool, i));
        if (picked.every((p) => visiblyDifferent(p, t, mode, lock, paint))) picked.push(t);
      }
      return picked;
    },
  };
}
