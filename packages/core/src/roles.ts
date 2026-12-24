import type { Oklch } from './color.js';

export type Role =
  | 'ground' | 'surface' | 'line' // neutral
  | 'ink' | 'muted' // text
  | 'accent' | 'accentInk' | 'accent2' // brand
  | 'success' | 'warning' | 'danger' // status: left alone by default
  | 'data'; // tells categories apart: differences are kept

export const SEMANTIC_ROLES = ['success', 'warning', 'danger'] as const;

/** One distinct color found in a page, with how it is used. Collected by the overlay. */
export interface ColorUse {
  id: string;
  color: Oklch;
  /** CSS variable names that hold this color, without the leading dashes. */
  names?: string[];
  /** Share of the visible page painted with it as a background, 0-1. */
  backgroundArea?: number;
  /** Number of places that use it, by kind. */
  text?: number;
  border?: number;
  /** Background of a button-like element, or color of a link. */
  interactive?: number;
  /** Share of the page covered by buttons in this color. What people call "the site's color". */
  buttonArea?: number;
  /** Text placed on top of an interactive background. */
  onInteractive?: number;
  /** Set when sibling elements of one kind each carry their own color (chart series, tags). */
  siblingGroup?: string;
  /** Not on screen now, but belongs to the same element as this color (hover, focus). */
  like?: string;
  /** Other colors in the same gradient. */
  blendsWith?: string[];
  /** Shadows: neutral ones are left alone. */
  shadow?: boolean;
}

export interface RoleGuess {
  role: Role | null;
  /** Which rule decided. `null` role means "leave it alone and report it". */
  because: 'name' | 'data' | 'use' | 'chroma' | 'family' | 'shadow' | 'unsure';
}

const NAME_RULES: readonly (readonly [RegExp, Role])[] = [
  [/(^|[-_])(danger|error|destructive|negative|bad|invalid|critical)([-_]|$)/i, 'danger'],
  [/(^|[-_])(success|positive|good|valid|ok)([-_]|$)/i, 'success'],
  [/(^|[-_])(warning|warn|caution)([-_]|$)/i, 'warning'],
];

export const NEUTRAL_CHROMA = 0.045;

/** Clear reds and greens usually mean something even when no name says so. */
const looksLikeStatus = ({ c, h }: Oklch): boolean =>
  c > 0.1 && ((h > 12 && h < 42) || (h > 138 && h < 166));
/** A pale wash behind a label or a notice (green-100, amber-50). It has a hue even if a faint one. */
const isTint = (u: ColorUse): boolean =>
  u.color.l > 0.9 && u.color.c > 0.014 && !u.text && (u.backgroundArea ?? 0) > 0 && u.backgroundArea! < 0.1;
const statusHue = (h: number): boolean => (h > 12 && h < 42) || (h > 68 && h < 104) || (h > 138 && h < 168);
const apart = (a: number, b: number): number => Math.abs(((a - b + 540) % 360) - 180);

/** Decide the role of every color. The first rule that matches wins (spec 6.3). */
export function classify(uses: readonly ColorUse[]): Map<string, RoleGuess> {
  const out = new Map<string, RoleGuess>();
  const put = (u: ColorUse, role: Role | null, because: RoleGuess['because']): void => {
    if (!out.has(u.id)) out.set(u.id, { role, because });
  };
  const open = (): ColorUse[] => uses.filter((u) => !out.has(u.id));
  const neutral = (u: ColorUse): boolean => u.color.c < NEUTRAL_CHROMA && !isTint(u);

  // 1. The name says it.
  for (const u of uses) {
    for (const [re, role] of NAME_RULES) {
      if (u.names?.some((n) => re.test(n))) put(u, role, 'name');
    }
  }

  // 2. Data. One variable that holds three or more clearly different hues tells things apart
  //    (--c on every row of a price table).
  const byName = new Map<string, ColorUse[]>();
  for (const u of open()) {
    if (neutral(u)) continue;
    for (const n of u.names ?? []) byName.set(n, [...(byName.get(n) ?? []), u]);
  }
  for (const [name, members] of byName) {
    const hues: number[] = [];
    for (const u of members) if (hues.every((h) => apart(h, u.color.h) > 24)) hues.push(u.color.h);
    if (hues.length < 3) continue;
    for (const u of members) {
      u.siblingGroup ??= `--${name}`;
      put(u, 'data', 'data');
    }
  }
  //    Or three or more siblings, each with its own saturated color.
  const groups = new Map<string, ColorUse[]>();
  for (const u of open()) {
    if (!u.siblingGroup || neutral(u)) continue;
    groups.set(u.siblingGroup, [...(groups.get(u.siblingGroup) ?? []), u]);
  }
  for (const members of groups.values()) {
    if (members.length >= 3) for (const u of members) put(u, 'data', 'data');
  }

  // Plain gray shadows look right on any palette.
  for (const u of open()) if (u.shadow && neutral(u)) put(u, null, 'shadow');

  // 3. Use and area. Backgrounds: the largest is the page, other neutral ones are surfaces.
  const backgrounds = open()
    .filter((u) => neutral(u) && (u.backgroundArea ?? 0) > 0.01)
    .sort((a, b) => (b.backgroundArea ?? 0) - (a.backgroundArea ?? 0));
  backgrounds.forEach((u, i) => put(u, i === 0 ? 'ground' : 'surface', 'use'));
  const ground = backgrounds[0];

  const main = (u: ColorUse): number => Math.max(u.text ?? 0, u.border ?? 0, u.onInteractive ?? 0);
  for (const u of open()) {
    if (neutral(u) && (u.onInteractive ?? 0) > 0 && u.onInteractive === main(u)) put(u, 'accentInk', 'use');
  }
  // Text: the most common one is the ink; anything closer to the background is muted.
  const texts = open()
    .filter((u) => neutral(u) && (u.text ?? 0) > 0 && u.text === main(u))
    .sort((a, b) => (b.text ?? 0) - (a.text ?? 0));
  if (texts.length > 0) {
    const base = ground?.color.l ?? 1;
    const away = (u: ColorUse): number => Math.abs(u.color.l - base);
    const strongest = Math.max(...texts.map(away));
    const ink = texts.find((u) => away(u) > strongest - 0.12)!;
    for (const u of texts) put(u, u === ink || away(u) >= away(ink) - 0.06 ? 'ink' : 'muted', 'use');
  }
  for (const u of open()) if (neutral(u) && (u.border ?? 0) > 0) put(u, 'line', 'use');

  // 4. Saturated colors on buttons and links are the brand.
  const brand = open()
    .filter((u) => !neutral(u) && (u.interactive ?? 0) > 0)
    .sort((a, b) => (b.buttonArea ?? 0) - (a.buttonArea ?? 0) || (b.interactive ?? 0) - (a.interactive ?? 0));
  if (brand.length === 0) {
    // No colored button or link: take the most visible color that does not look like a status.
    const seen = (u: ColorUse): number => (u.backgroundArea ?? 0) * 200 + (u.text ?? 0) + (u.border ?? 0);
    const top = open()
      .filter((u) => !neutral(u) && !u.shadow && !looksLikeStatus(u.color) && seen(u) > 0)
      .sort((a, b) => seen(b) - seen(a))[0];
    if (top) brand.push(top);
  }
  // One red "Delete" next to one violet "Add" must not make red the brand.
  const calm = brand.find((u) => !looksLikeStatus(u.color));
  const lead = calm && calm.interactive! * 3 >= (brand[0]!.interactive ?? 0) ? calm : brand[0];
  for (const u of brand) {
    // A red button next to a violet one says "delete". It is not a second brand color.
    if (u !== lead && looksLikeStatus(u.color) && apart(u.color.h, lead!.color.h) > 24) continue;
    put(u, apart(u.color.h, lead!.color.h) > 40 ? 'accent2' : 'accent', 'chroma');
  }

  // Hover and focus colors follow the color they replace.
  for (const u of open()) {
    const base = u.like === undefined ? undefined : out.get(u.like);
    if (!base?.role || base.role === 'data') continue;
    // A gray border that turns violet on hover does not make violet a border gray.
    const brandRole = base.role === 'accent' || base.role === 'accent2';
    if (brandRole !== neutral(u)) put(u, base.role, 'family');
  }
  // The far end of a brand gradient is part of the brand, whatever its hue.
  for (const u of open()) {
    if (neutral(u) || !u.blendsWith?.length) continue;
    if (u.blendsWith.some((id) => out.get(id)?.role === 'accent' || (lead && apart(uses.find((x) => x.id === id)?.color.h ?? 0, lead.color.h) < 24))) put(u, 'accent2', 'family');
  }
  // Tints and shades of a brand color belong to it, wherever they are used.
  // Neighbours of neighbours count too: sky, blue and violet are one family.
  const kin = (): ColorUse[] => uses.filter((u) => {
    const role = out.get(u.id)?.role;
    return !neutral(u) && (role === 'accent' || role === 'accent2');
  });
  for (let grew = true; grew;) {
    grew = false;
    const family = kin();
    for (const u of open()) {
      if (neutral(u) || looksLikeStatus(u.color)) continue;
      const near = family.find((f) => apart(u.color.h, f.color.h) < 34);
      if (!near) continue;
      put(u, lead && apart(u.color.h, lead.color.h) < 24 ? 'accent' : 'accent2', 'family');
      grew = true;
    }
  }
  for (const u of open()) if (isTint(u) && !statusHue(u.color.h)) put(u, 'surface', 'family');
  // Grays that are not on screen now (another page, a closed menu): go by lightness.
  if (ground) {
    for (const u of open()) {
      if (!neutral(u)) continue;
      const away = Math.abs(u.color.l - ground.color.l);
      put(u, away < 0.06 ? 'surface' : away < 0.2 ? 'line' : away < 0.62 ? 'muted' : 'ink', 'family');
    }
  }

  // 5. Not sure: do not touch it.
  for (const u of open()) put(u, null, 'unsure');
  return out;
}
