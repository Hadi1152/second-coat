/**
 * Virtual users with a hidden taste, answering the real learner from packages/core.
 * Their axis weights differ from the tool's own. `slips` is the share of flipped answers.
 */
import { createLearner, plannedRounds, random, startsFor, toVector, type Answer, type Taste } from '../packages/core/src/index.js';

const W = [1.6, 0.9, 0.6, 0.8, 0.7, 0.5];

export interface SimOptions {
  users: number;
  slips: number;
  /** Fixed session length. Left out, it follows the tool's own plan. */
  rounds?: number;
  /** When set, the user says "neither" if both options are further than this. */
  neitherBeyond?: number;
  seed?: number;
}

export interface SimResult {
  median: number;
  worstQuarter: number;
  hueError: number;
  /** Average number of "neither" answers per session. */
  neither: number;
}

function quantile(xs: number[], q: number): number {
  const s = [...xs].sort((a, b) => a - b);
  const i = (s.length - 1) * q;
  const lo = Math.floor(i);
  return s[lo]! + (s[Math.min(lo + 1, s.length - 1)]! - s[lo]!) * (i - lo);
}

export function simulate({ users, slips, rounds, neitherBeyond, seed = 7 }: SimOptions): SimResult {
  const rnd = random(seed);
  const gauss = (): number => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());
  const beats: number[] = [];
  const hues: number[] = [];
  let neither = 0;

  for (let u = 0; u < users; u++) {
    const hidden = Array.from({ length: 6 }, rnd);
    const w = W.map((x) => x * Math.exp(gauss() * 0.35));
    const far = (v: ArrayLike<number>): number => {
      let h = Math.abs(v[0]! - hidden[0]!);
      h = Math.min(h, 1 - h) * 2;
      let s = (h * w[0]!) ** 2;
      for (let k = 1; k < 6; k++) s += ((v[k]! - hidden[k]!) * w[k]!) ** 2;
      return s;
    };
    const cost = (t: Taste): number => far(toVector(t));

    const mode = u % 2 ? 'dark' : 'light';
    const learner = createLearner({ mode, starts: startsFor(mode), seed: seed * 1000 + u });
    let refused = 0;
    for (let r = 0; r < (rounds ?? plannedRounds(refused)); r++) {
      const [a, b] = learner.nextPair();
      let answer: Answer = cost(a) < cost(b) ? 1 : 2;
      if (neitherBeyond !== undefined && Math.min(cost(a), cost(b)) > neitherBeyond) {
        answer = 0;
        neither++;
        refused++;
      } else if (rnd() < slips) answer = answer === 1 ? 2 : 1;
      learner.choose(answer);
    }
    const est = learner.estimate().taste;
    const mine = cost(est);
    let better = 0;
    for (let i = 0; i < 1000; i++) if (far(Array.from({ length: 6 }, rnd)) > mine) better++;
    beats.push(better / 1000);
    const dh = Math.abs(est.hue - hidden[0]!);
    hues.push(Math.min(dh, 1 - dh) * 360);
  }
  return {
    median: quantile(beats, 0.5),
    worstQuarter: quantile(beats, 0.25),
    hueError: quantile(hues, 0.5),
    neither: neither / users,
  };
}
