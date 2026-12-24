import { toCss } from './color.js';
import type { Palette } from './palette.js';

const NAMES: readonly (readonly [keyof Palette, string, string])[] = [
  ['ground', 'ground', 'page background'],
  ['surface', 'surface', 'cards and panels'],
  ['line', 'line', 'dividers and card edges'],
  ['ink', 'ink', 'main text'],
  ['muted', 'muted', 'secondary text, field borders'],
  ['accent', 'accent', 'main buttons, links, focus ring'],
  ['accentInk', 'accent-ink', 'text on accent'],
  ['accent2', 'accent-2', 'second brand color'],
  ['success', 'success', 'status only'],
  ['warning', 'warning', 'status only'],
  ['danger', 'danger', 'status only'],
];

/** The palette as CSS variables. When there is one brand color, --accent-2 points at it. */
export function tokensCss(p: Palette): string {
  const lines = NAMES.map(([role, name, use]) => {
    const value = role === 'accent2' && p.accent2 === p.accent ? 'var(--accent)' : toCss(p[role]);
    return `  --${name}: ${value};`.padEnd(46) + ` /* ${use} */`;
  });
  return `:root {\n${lines.join('\n')}\n}\n`;
}
