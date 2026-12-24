import type { Mode, Taste } from './palette.js';

export interface StartingPoint {
  id: string;
  mode: Mode;
  taste: Taste;
}

const p = (
  id: string, mode: Mode, hueDeg: number,
  chroma: number, lightness: number, warmth: number, ground: number, second = 0,
): StartingPoint => ({
  id, mode, taste: { hue: hueDeg / 360, chroma, lightness, warmth, ground, second },
});

/** Hand-picked tastes, spread over the space. The first comparison comes from here. */
export const STARTING_POINTS: readonly StartingPoint[] = [
  //            hue  chroma light warm  ground second
  p('L1', 'light', 258, 0.85, 0.55, 0.50, 0.25),
  p('L2', 'light', 160, 0.55, 0.25, 0.62, 0.45),
  p('L3', 'light', 28, 0.80, 0.70, 0.80, 0.55),
  p('L4', 'light', 250, 0.18, 0.10, 0.30, 0.55),
  p('L5', 'light', 70, 0.75, 0.75, 0.55, 0.15),
  p('L6', 'light', 350, 0.60, 0.35, 0.66, 0.30),
  p('L7', 'light', 200, 0.85, 0.50, 0.35, 0.80),
  p('L8', 'light', 300, 0.40, 0.45, 0.45, 0.65),
  p('L9', 'light', 128, 0.60, 0.40, 0.95, 0.80),
  p('L10', 'light', 45, 0.30, 0.15, 0.72, 0.10),
  p('L11', 'light', 268, 0.70, 0.30, 0.55, 0.35, 0.85),
  p('L12', 'light', 178, 0.80, 0.40, 0.50, 0.05, 0.62),
  p('D1', 'dark', 262, 0.90, 0.20, 0.30, 0.50),
  p('D2', 'dark', 165, 0.65, 0.60, 0.40, 0.85),
  p('D3', 'dark', 80, 0.85, 0.85, 0.60, 0.40),
  p('D4', 'dark', 35, 0.65, 0.10, 0.90, 0.10),
  p('D5', 'dark', 240, 0.12, 0.95, 0.50, 1.00),
  p('D6', 'dark', 345, 0.70, 0.15, 0.50, 0.70),
  p('D7', 'dark', 200, 0.80, 0.55, 0.05, 0.05),
  p('D8', 'dark', 300, 0.50, 0.35, 0.25, 0.25),
  p('D9', 'dark', 122, 0.80, 0.80, 0.55, 0.65),
  p('D10', 'dark', 75, 0.18, 0.75, 1.00, 0.45),
  p('D11', 'dark', 232, 0.60, 0.60, 0.10, 0.60, 0.80),
  p('D12', 'dark', 52, 0.95, 0.35, 0.45, 0.20, 0.72),
];

export const startsFor = (mode: Mode): Taste[] =>
  STARTING_POINTS.filter((s) => s.mode === mode).map((s) => s.taste);
