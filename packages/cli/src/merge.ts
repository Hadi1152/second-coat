/** Many pages, one result: what they agree on goes in one file, what belongs to one page stays with it. */
import type { Report } from './export.js';

export interface PageFile { page: string; file: string; report: Report }
export interface Merged { shared: Report; pages: PageFile[] }

const NOTHING: Omit<Report, 'page'> = { app: false, roles: [], variables: [], literals: [], rules: [], keyframes: [], overrides: [], kept: [], blockedSheets: 0 };

/** Lists that each keep their own order, woven into one that keeps all of them. */
function weave<T>(lists: readonly (readonly T[])[], key: (item: T) => string): T[] {
  const out: { key: string; items: T[] }[] = [];
  for (const list of lists) {
    const groups = new Map<string, T[]>();
    for (const x of list) groups.set(key(x), [...(groups.get(key(x)) ?? []), x]);
    let at = 0;
    for (const [k, items] of groups) {
      const i = out.findIndex((g) => g.key === k);
      if (i < 0) out.splice(at++, 0, { key: k, items });
      else at = Math.max(at, i + 1); // the first page to name it decides
    }
  }
  return out.flatMap((g) => g.items);
}

const id = (...parts: unknown[]): string => JSON.stringify(parts);
const same = <T>(lists: readonly T[]): boolean => new Set(lists.map((l) => JSON.stringify(l))).size === 1;

/** A file name anybody can read: /blog/first-post.html is blog-first-post.css. */
export function fileNames(paths: readonly string[]): string[] {
  const used = new Set<string>();
  return paths.map((path, i) => {
    let plain = path;
    try { plain = decodeURIComponent(path); } catch { /* as it is */ }
    const base = plain.toLowerCase().replace(/\.(html?|php|aspx?|jsp)$/, '').replace(/(^|\/)index$/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60)
      || (/^\/(index\.\w+)?$/.test(plain) ? 'home' : `page-${i + 1}`);
    const safe = /^(con|prn|aux|nul|com\d|lpt\d)$/.test(base) ? `${base}-page` : base; // names Windows keeps for itself
    let name = safe;
    for (let n = 2; used.has(name); n++) name = `${safe}-${n}`;
    used.add(name);
    return `${name}.css`;
  });
}

export function mergeReports(reports: readonly Report[]): Merged {
  const first = reports[0]!;
  if (reports.length === 1) return { shared: first, pages: [] };
  const own = reports.map((r): Report => ({ ...NOTHING, page: r.page }));
  const shared: Report = {
    ...NOTHING, page: first.page, app: first.app, roles: first.roles,
    kept: [...new Set(reports.flatMap((r) => r.kept))], blockedSheets: Math.max(...reports.map((r) => r.blockedSheets)),
  };

  if (first.app) {
    // Styles that were loaded once stay loaded here, on whatever page. One value for each, everywhere.
    shared.variables = weave(reports.map((r) => r.variables), (v) => id(v.name, v.selector, v.conditions));
    shared.rules = weave(reports.map((r) => r.rules.filter((x) => !x.here)), (x) => id(x.selector, x.prop, x.conditions));
    shared.keyframes = weave(reports.map((r) => r.keyframes), (k) => k.slice(0, k.indexOf('{')).trim());
    reports.forEach((r, i) => { own[i]!.rules = r.rules.filter((x) => x.here); });
  } else {
    // Pages with styles of their own: the same name can mean something else next door.
    // Shared is only what every page asked for, letter for letter.
    const names = [...new Set(reports.flatMap((r) => r.variables.map((v) => v.name)))];
    const agreed = new Set(names.filter((n) => same(reports.map((r) => r.variables.filter((v) => v.name === n)))));
    shared.variables = first.variables.filter((v) => agreed.has(v.name));
    // Rules win or lose by their order, so a page that differs anywhere gets its whole list after the shared part.
    const rules = same(reports.map((r) => r.rules));
    const frames = same(reports.map((r) => r.keyframes));
    const keyed = reports.map((r) => new Set(r.rules.map((x) => JSON.stringify(x))));
    shared.rules = first.rules.filter((x) => keyed.every((k) => k.has(JSON.stringify(x))));
    if (frames) shared.keyframes = first.keyframes;
    reports.forEach((r, i) => {
      own[i]!.variables = r.variables.filter((v) => !agreed.has(v.name));
      if (!rules) own[i]!.rules = r.rules;
      if (!frames) own[i]!.keyframes = r.keyframes;
    });
  }
  // A path to one element means nothing on another page.
  reports.forEach((r, i) => { own[i]!.overrides = r.overrides; });

  // The same written color can become two different ones. Then the table says which is for where.
  const literals = new Map<string, Map<string, { item: Report['literals'][number]; pages: string[] }>>();
  for (const r of reports) {
    for (const l of r.literals) {
      const to = literals.get(id(l.from, l.kind)) ?? new Map<string, { item: typeof l; pages: string[] }>();
      const had = to.get(l.to);
      if (had) { had.pages.push(r.page); had.item = { ...had.item, places: [...new Set([...had.item.places, ...l.places])].slice(0, 200) }; } else to.set(l.to, { item: l, pages: [r.page] });
      literals.set(id(l.from, l.kind), to);
    }
  }
  for (const to of literals.values()) {
    for (const { item, pages } of to.values()) shared.literals.push(to.size === 1 ? item : { ...item, kind: `${item.kind}, on ${pages.slice(0, 6).join(' ')}` });
  }

  const files = fileNames(reports.map((r) => r.page));
  return {
    shared,
    pages: own.map((report, i) => ({ page: report.page, file: files[i]!, report }))
      .filter(({ report: r }) => r.variables.length + r.rules.length + r.keyframes.length + r.overrides.length > 0),
  };
}
