/** Suggestions for one particular page, worked out from its own colors and logo. No AI. */
import { deltaE, hueDelta, wrapHue } from './color.js';
import { chromaCeiling, fitPalette, KEEP_PAIR, type Mode, type Palette, type Taste } from './palette.js';

export type IdeaKey = 'logo' | 'logoWarm' | 'calm' | 'warm' | 'fresh' | 'deep' | 'opposite' | 'quiet' | 'earth' | 'berry' | 'leaf';

export interface Idea {
  key: IdeaKey;
  taste: Taste;
  palette: Palette;
}

export interface PageFacts {
  own: Palette;
  mode: Mode;
  /** Main hues of the logo, strongest first, each with its share of the colored pixels. */
  logo?: readonly { h: number; share: number }[];
}

const gap = (a: number, b: number): number => Math.abs(hueDelta(a, b));
const isWarm = (h: number): boolean => gap(h, 58) < 38;

/** Where the page stands now, on the same axes a taste uses. */
export function ownTaste(own: Palette, mode: Mode): Taste {
  const floor = 0.035;
  const span = chromaCeiling(own.accent.h) - floor;
  const chroma = Math.min(1, Math.max(0, (own.accent.c - floor) / span)) ** (1 / 1.15);
  const lean = Math.cos((hueDelta(78, own.ground.h) * Math.PI) / 180); // 1 warm, -1 cool
  const tinted = Math.min(1, own.ground.c / (mode === 'dark' ? 0.02 : 0.013));
  return { hue: wrapHue(own.accent.h) / 360, chroma, lightness: 0.5, warmth: 0.5 + 0.5 * lean * tinted, ground: 0.6, second: KEEP_PAIR };
}

/** Up to `count` suggestions that look different from the page and from each other. Best first. */
export function recommend({ own, mode, logo = [] }: PageFacts, count = 5): Idea[] {
  const now = ownTaste(own, mode);
  const main = logo[0];
  const warmLogo = logo.find((l) => isWarm(l.h) && l !== main && l.share > 0.01);
  // A cool logo picture shows its own dark halo on a brown page. Keep the ground nearly neutral.
  const cool = { warmth: 0.25, ground: main && isWarm(main.h) ? 0.15 : 0.6 };
  // Turned from blue-violet to orange, the second color would land on green. Closer together it is gold.
  const warm = { second: 0, warmth: 0.85, ground: main && !isWarm(main.h) ? 0.15 : 0.6 };
  const at = (h: number, rest: Partial<Taste>): Taste => ({ ...now, ...rest, hue: wrapHue(h) / 360 });

  /** key, taste, how well it suits this page before the checks below. */
  const list: [IdeaKey, Taste, number][] = [];
  if (main) {
    // The logo may show the page's own hue already. Then its second hue is the news.
    const news = gap(main.h, own.accent.h) > 14 ? main : logo.find((l) => gap(l.h, own.accent.h) > 25 && l.share > 0.08);
    if (news) list.push(['logo', at(news.h, { chroma: Math.min(0.8, Math.max(0.5, now.chroma)), ...(isWarm(news.h) ? warm : {}) }), 3]);
  }
  list.push(['calm', at(own.accent.h, { chroma: now.chroma * 0.5, ground: 0.35 }), 2.6]);
  if (warmLogo) list.push(['logoWarm', at(warmLogo.h, { chroma: 0.7, ...warm }), 2.4]);
  else list.push(['warm', at(62, { chroma: 0.72, ...warm }), 1.6]);
  list.push(
    ['fresh', at(172, { chroma: 0.6, warmth: 0.4, ground: 0.5 }), 1.5],
    ['deep', at(246, { chroma: 0.55, ...cool }), 1.4],
    ['opposite', at(own.accent.h + 180, { chroma: 0.55, warmth: 0.5, ground: 0.4 }), 1],
    ['earth', at(38, { chroma: 0.5, ...warm }), 0.9],
    ['berry', at(350, { chroma: 0.5, ...warm, warmth: 0.6 }), 0.8],
    ['leaf', at(128, { second: 0, chroma: 0.55, warmth: 0.6, ground: 0.5 }), 0.7],
    ['quiet', at(own.accent.h, { chroma: 0.04, ground: 0.1, warmth: 0.5 }), 1.2],
  );

  const scored = list.map(([key, taste, base]) => {
    const palette = fitPalette(taste, own, mode);
    const { h, c } = palette.accent;
    let score = base;
    const fromLogo = key === 'logo' || key === 'logoWarm';
    // The logo stays on the page whatever we do: sit next to it, or right across from it.
    if (main && c > 0.05 && !fromLogo) {
      const d = gap(h, main.h);
      score += d < 40 || d > 150 ? 0.6 : d < 75 ? 0 : -0.4;
    }
    // A brand color that looks like "error" makes every button a warning.
    if (c > 0.09 && gap(h, own.danger.h) < 16) score -= 1.5;
    // The violet every assistant reaches for.
    if (!fromLogo && key !== 'calm' && c > 0.1 && h > 268 && h < 312) score -= 1.5;
    return { key, taste, palette, score };
  }).sort((a, b) => b.score - a.score);

  const looks = (a: Palette, b: Palette): number =>
    deltaE(a.accent, b.accent) + 0.5 * deltaE(a.accent2, b.accent2) + 2 * deltaE(a.ground, b.ground);
  const out: Idea[] = [];
  // Clearly different ones first. On a nearly gray page that can leave gaps: fill them with closer ones.
  for (const least of [0.075, 0.05]) {
    for (const { key, taste, palette } of scored) {
      if (out.length === count) return out;
      if (out.some((o) => o.key === key || looks(o.palette, palette) < least)) continue;
      if (looks(palette, own) >= 0.05) out.push({ key, taste, palette });
    }
  }
  return out;
}
