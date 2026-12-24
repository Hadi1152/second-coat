import { clamp, hueDelta, toGamut, wrapHue, type Oklch } from './color.js';
import { chromaCeiling, MAX_GROUND_CHROMA, type Palette } from './palette.js';
import { SEMANTIC_ROLES, type Role } from './roles.js';

const NEUTRAL: readonly Role[] = ['ground', 'surface', 'line', 'ink', 'muted'];

/** Within this distance of its anchor, a color keeps its exact lightness difference. */
const NEAR = 0.12;

/**
 * Lightness relative to a moved anchor. Close by (hover, active) the difference is kept as is.
 * Further away it is squeezed so that white stays white and black stays black, otherwise a pale
 * tint of the brand color would turn murky when the brand color gets darker.
 */
function moveLightness(l: number, from: number, to: number): number {
  const d = l - from;
  const up = d > 0;
  const step = Math.min(NEAR, up ? 1 - to : to);
  if (Math.abs(d) <= NEAR) return clamp(to + Math.sign(d) * Math.min(Math.abs(d), step));
  const end = up ? 1 : 0;
  const start = to + (up ? step : -step);
  const t = (Math.abs(d) - NEAR) / Math.max(1e-6, Math.abs(end - from) - NEAR);
  return clamp(start + (end - start) * clamp(t));
}

/**
 * Brand colors turn together, so a sky-to-violet gradient becomes another pair of neighbours
 * and not one flat color. How far apart they stand changes only as much as the two anchors do.
 */
function moveBrand(from: Oklch, l: number, source: Palette, target: Palette): Oklch {
  const before = hueDelta(source.accent.h, source.accent2.h);
  const after = hueDelta(target.accent.h, target.accent2.h);
  const own = hueDelta(source.accent.h, from.h);
  let turn = Math.abs(before) > 8 ? own * (after / before) : own;
  // Halfway between two opposite colors lies a third one nobody asked for. Take the nearer side.
  if (Math.abs(after) > 80 && Math.abs(before) > 8) turn = own / before < 0.5 ? own : after + (own - before);
  const h = wrapHue(target.accent.h + turn);
  // A gray brand color has no ratio to keep: the new chroma is added instead.
  const c = source.accent.c > 0.03 ? from.c * (target.accent.c / source.accent.c) : from.c + target.accent.c - source.accent.c;
  return toGamut({ ...from, l, c: clamp(c, 0, Math.max(chromaCeiling(h) * 1.1, 0.02)), h });
}

/**
 * Move one color from the old palette to the new one. What is kept is its position relative
 * to the anchor of its role: lightness difference, chroma ratio, alpha. That is why hover
 * states, tints and shadows stay in step without us knowing about them.
 *
 * Contrast is not checked here, because it depends on what is behind the color.
 * The caller does that with `ensureContrast`.
 */
export function recolor(from: Oklch, role: Role, source: Palette, target: Palette): Oklch {
  if (role === 'data' || (SEMANTIC_ROLES as readonly Role[]).includes(role)) return { ...from };
  const a = source[role];
  const b = target[role];

  const l = moveLightness(from.l, a.l, b.l);
  if (role === 'accent' || role === 'accent2') return moveBrand(from, l, source, target);
  let c = a.c > 0.012 ? b.c * (from.c / a.c) : b.c + (from.c - a.c);
  // A single odd color must not turn into a neon one.
  c = clamp(c, 0, Math.max(b.c * 1.35, from.c <= a.c ? b.c : 0));
  if (NEUTRAL.includes(role)) c = Math.min(c, MAX_GROUND_CHROMA);
  return toGamut({ ...from, l, c, h: b.h });
}
