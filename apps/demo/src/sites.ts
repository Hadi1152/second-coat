import { fromHex, type Mode, type Palette } from '@secondcoat/core';
import type { Decor } from '@secondcoat/overlay';
import kiln from '../sites/kiln.html';
import pulse from '../sites/pulse.html';
import wheel from '../sites/wheel.html';

export interface Site {
  id: 'wheel' | 'pulse' | 'kiln';
  html: string;
  lang: 'ar' | 'en';
  name: string;
  about: string;
  mode: Mode;
  decor: Partial<Decor>;
  /** The colors an AI assistant typically gives a page like this. */
  original: Palette;
}

const colors = (hex: Record<keyof Palette, string>): Palette =>
  Object.fromEntries(Object.entries(hex).map(([k, v]) => [k, fromHex(v)])) as Palette;

export const SITES: readonly Site[] = [
  {
    id: 'wheel', html: wheel, lang: 'ar', name: 'دولاب', about: 'صيانة دراجات، عربي، فاتح', mode: 'light', decor: {},
    original: colors({
      ground: '#f9fafb', surface: '#ffffff', line: '#e5e7eb', ink: '#111827', muted: '#6b7280',
      accent: '#4f46e5', accentInk: '#ffffff', accent2: '#7c3aed',
      success: '#15803d', warning: '#b45309', danger: '#dc2626',
    }),
  },
  {
    id: 'pulse', html: pulse, lang: 'en', name: 'Pulse', about: 'لوحة مراقبة، إنكليزي، داكن', mode: 'dark',
    decor: { gradients: true, glow: true },
    original: colors({
      ground: '#0b1120', surface: '#151e32', line: '#263248', ink: '#f1f5f9', muted: '#94a3b8',
      accent: '#8b5cf6', accentInk: '#ffffff', accent2: '#22d3ee',
      success: '#34d399', warning: '#fbbf24', danger: '#f87171',
    }),
  },
  {
    id: 'kiln', html: kiln, lang: 'en', name: 'Kiln', about: 'متجر خزف، إنكليزي، فاتح', mode: 'light', decor: {},
    original: colors({
      ground: '#ffffff', surface: '#f8fafc', line: '#e2e8f0', ink: '#0f172a', muted: '#64748b',
      accent: '#059669', accentInk: '#ffffff', accent2: '#0ea5e9',
      success: '#059669', warning: '#b45309', danger: '#dc2626',
    }),
  },
];

/** Build one copy of a site. Copies are independent, so one page can hold many. */
export function makeSite(site: Site): HTMLElement {
  const el = document.createElement('div');
  el.className = site.id;
  el.lang = site.lang;
  el.dir = site.lang === 'ar' ? 'rtl' : 'ltr';
  el.innerHTML = site.html;
  return el;
}
