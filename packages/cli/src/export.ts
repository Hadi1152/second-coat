import { mkdir, open, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { basename, extname, join, relative, resolve, sep } from 'node:path';
import { findColors, parseColor, toHex } from '@secondcoat/core';
import { mergeReports } from './merge.js';

/** What the page sends. Checked field by field: it comes from a browser. */
export interface Report {
  page: string;
  /** One document for every page, as frameworks do. */
  app: boolean;
  roles: { role: string; from: string; to: string }[];
  variables: { name: string; selector: string; conditions: string[]; from: string; to: string }[];
  literals: { from: string; to: string; kind: string; places: string[] }[];
  rules: { selector: string; conditions: string[]; prop: string; value: string; important: boolean; /** Names one element of this page. */ here?: boolean }[];
  keyframes: string[];
  overrides: { selector: string; prop: string; value: string; why: string }[];
  kept: string[];
  blockedSheets: number;
}

const text = (v: unknown): string => {
  if (typeof v !== 'string' || v.length > 20_000) throw new Error('Bad report');
  return v;
};
/** Text that lands inside a style sheet must not be able to end its block. */
const css = (v: unknown): string => {
  const s = text(v);
  if (/[{}]|\/\*|\*\/|<\/|@import/i.test(s)) throw new Error('Bad report');
  return s;
};
/** One whole @keyframes rule: frames of declarations, nothing nested deeper. */
const keyframes = (v: unknown): string => {
  const s = text(v).trim();
  if (!/^@keyframes\s+[\w-]+\s*\{(\s*[\d.%,\sa-z]+\{[^{}]*\}\s*)*\}$/i.test(s) || /\/\*|<\/|@import/i.test(s)) throw new Error('Bad report');
  return s;
};
const list = <T>(v: unknown, read: (item: Record<string, unknown>) => T): T[] => {
  if (!Array.isArray(v) || v.length > 20_000) throw new Error('Bad report');
  return v.map((i) => read((i ?? {}) as Record<string, unknown>));
};
const texts = (v: unknown, read: (x: unknown) => string): string[] => {
  if (!Array.isArray(v) || v.length > 200) throw new Error('Bad report');
  return v.map(read);
};

export function readReport(input: unknown): Report {
  if (typeof input !== 'object' || input === null) throw new Error('Bad report');
  const r = input as Record<string, unknown>;
  return {
    page: text(r['page']),
    app: r['app'] === true,
    roles: list(r['roles'], (x) => ({ role: text(x['role']), from: text(x['from']), to: text(x['to']) })),
    variables: list(r['variables'], (x) => ({
      name: css(x['name']), selector: css(x['selector']), conditions: texts(x['conditions'], css), from: text(x['from']), to: css(x['to']),
    })),
    literals: list(r['literals'], (x) => ({ from: text(x['from']), to: text(x['to']), kind: text(x['kind']), places: texts(x['places'], text) })),
    rules: list(r['rules'], (x) => ({
      selector: css(x['selector']), conditions: texts(x['conditions'], css), prop: css(x['prop']), value: css(x['value']), important: x['important'] === true, ...(x['here'] === true ? { here: true } : {}),
    })),
    overrides: list(r['overrides'], (x) => ({ selector: css(x['selector']), prop: css(x['prop']), value: css(x['value']), why: css(x['why']) })),
    keyframes: texts(r['keyframes'], keyframes),
    kept: texts(r['kept'], text),
    blockedSheets: Number(r['blockedSheets']) || 0,
  };
}

/** Rules in order, neighbours with the same selector merged, at-rules nested around them. */
function block(items: { selector: string; conditions: string[]; line: string }[]): string {
  const out: string[] = [];
  let i = 0;
  while (i < items.length) {
    const { selector, conditions } = items[i]!;
    const lines: string[] = [];
    const same = (x: (typeof items)[number]): boolean => x.selector === selector && x.conditions.join() === conditions.join();
    while (i < items.length && same(items[i]!)) lines.push(items[i++]!.line);
    const pad = '  '.repeat(conditions.length);
    out.push(
      conditions.map((c, d) => '  '.repeat(d) + c + ' {\n').join('') +
      `${pad}${selector} {\n${[...new Set(lines)].map((l) => `${pad}  ${l}\n`).join('')}${pad}}\n` +
      conditions.map((_, d) => '  '.repeat(conditions.length - 1 - d) + '}\n').join(''),
    );
  }
  return out.join('\n');
}

export function tokensFile(r: Report, only?: string, more = false): string {
  const parts = only !== undefined ? [
    `/* Only for the page ${only.replace(/[*\r\n]/g, ' ')}\n   Load it there, after tokens.css. */\n`,
  ] : [
    '/* Colors chosen by a human comparing real screens.',
    `   Load this file after the site's own styles. ${more ? 'The files in pages/ come after it, each on the page it names.' : 'Nothing else is needed to get the look.'} */\n`,
  ];
  if (r.variables.length) {
    parts.push('/* 1. Your variables, new values */', block(r.variables.map((v) => ({ ...v, line: `${v.name}: ${v.to};` }))));
  }
  if (r.rules.length) {
    parts.push(
      '/* 2. Colors written directly in the styles. literals.md says where each one lives,\n   so they can move into the source and this part can go. */',
      block(r.rules.map((x) => ({ ...x, line: `${x.prop}: ${x.value}${x.important ? ' !important' : ''};` }))),
    );
  }
  if (r.keyframes.length) parts.push('/* Animations with new colors */', r.keyframes.join('\n') + '\n');
  if (r.overrides.length) {
    parts.push(
      '/* 3. Single elements: set by hand, or kept readable on their new background */',
      block(r.overrides.map((o) => ({ selector: o.selector, conditions: [], line: `${o.prop}: ${o.value} !important; /* ${o.why} */` }))),
    );
  }
  return parts.join('\n') + '\n';
}

export interface Hit { file: string; line: number; text: string }

const SOURCE = new Set(['.css', '.scss', '.sass', '.less', '.html', '.js', '.jsx', '.ts', '.tsx', '.mjs', '.vue', '.svelte', '.astro', '.svg', '.php', '.py']);
const SKIP = new Set(['node_modules', 'dist', 'build', 'out', 'coverage', 'vendor', '__pycache__', 'venv']);

/** Find where each color is written in the project, whatever syntax it is written in. */
export async function findInSource(dir: string, wanted: readonly string[]): Promise<Map<string, Hit[]>> {
  const found = new Map<string, Hit[]>(wanted.map((w) => [w, []]));
  if (wanted.length === 0) return found;
  let files = 0;
  const visit = async (at: string, depth: number): Promise<void> => {
    let entries;
    try { entries = await readdir(at, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (files > 4000) return;
      const path = join(at, e.name);
      if (e.isDirectory()) {
        if (depth < 12 && !SKIP.has(e.name) && !e.name.startsWith('.')) await visit(path, depth + 1);
      } else if (e.isFile() && SOURCE.has(extname(e.name).toLowerCase()) && !/\.min\.|\.map$/.test(e.name)) {
        files++;
        const f = await open(path);
        try {
          if ((await f.stat()).size > 1_000_000) continue;
          const lines = (await f.readFile('utf8')).split('\n');
          lines.forEach((line, i) => {
            if (line.length > 4000) return;
            for (const c of findColors(line, { names: false })) {
              const hits = found.get(toHex(c.color));
              if (hits && hits.length < 200) hits.push({ file: relative(dir, path).split(sep).join('/'), line: i + 1, text: c.text });
            }
          });
        } finally { await f.close(); }
      }
    }
  };
  await visit(dir, 0);
  return found;
}

export function literalsFile(r: Report, hits: Map<string, Hit[]>): string {
  const cell = (s: string): string => s.replace(/\|/g, '\\|').replace(/\s+/g, ' ');
  const out = ['# Colors written directly in the code\n'];
  out.push('Replace each color at the place it is named. Change nothing else on the line.');
  out.push('`tokens.css` already gives the new look without this. Doing it here makes the change permanent and clean.\n');
  const rows: string[] = [];
  const lost: string[] = [];
  for (const l of r.literals) {
    const hex = parseColor(l.from);
    const places = hex ? (hits.get(toHex(hex)) ?? []) : [];
    if (places.length === 0) lost.push(`| \`${cell(l.from)}\` | \`${cell(l.to)}\` | ${l.places.slice(0, 3).map((p) => `\`${cell(p)}\``).join('<br>')} |`);
    for (const p of places) rows.push(`| ${cell(p.file)}:${p.line} | \`${cell(p.text)}\` | \`${cell(l.to)}\` | ${l.kind} |`);
  }
  if (rows.length) out.push('| Where | Now | Becomes | Used as |', '|---|---|---|---|', ...[...new Set(rows)], '');
  if (lost.length) {
    out.push('## Not found in the source as written', '', 'They come from a framework, a config file, or a package.', '',
      '| Now | Becomes | Seen in |', '|---|---|---|', ...lost, '');
  }
  if (!rows.length && !lost.length) out.push('None. Every color on the page comes from a variable.\n');
  if (r.kept.length) out.push('## Left as they are', '', 'Their job was not clear, so they were not touched.', '', ...r.kept.map((k) => `- \`${cell(k)}\``), '');
  if (r.blockedSheets) out.push(`${r.blockedSheets} style sheet(s) from another site could not be read. Their colors are unchanged.\n`);
  return out.join('\n');
}

/** One report, or one for every page of the site. The page that was open comes first. */
export function readReports(input: unknown): Report[] {
  const pages = (input as { pages?: unknown } | null)?.pages;
  if (pages === undefined) return [readReport(input)];
  if (!Array.isArray(pages) || pages.length === 0 || pages.length > 60) throw new Error('Bad report');
  return pages.map(readReport);
}

/** Write the files into <project>/.secondcoat and nowhere else. */
export async function saveReport(input: unknown, project: string): Promise<{ dir: string; files: string[] }> {
  const { shared: report, pages } = mergeReports(readReports(input));
  const home = await realpath(resolve(project));
  const dir = join(home, '.secondcoat');
  await mkdir(dir, { recursive: true });
  // If .secondcoat is a link that leads out of the project, stop here.
  if ((await realpath(dir)) !== dir) throw new Error('.secondcoat points outside the project');
  const wanted = report.literals.flatMap((l) => { const c = parseColor(l.from); return c ? [toHex(c)] : []; });
  const hits = await findInSource(home, [...new Set(wanted)]);
  const files = { 'tokens.css': tokensFile(report, undefined, pages.length > 0), 'literals.md': literalsFile(report, hits) };
  for (const [name, body] of Object.entries(files)) await writeFile(join(dir, basename(name)), body, 'utf8');
  // Always as this save says, with nothing left over from the last one.
  const sub = join(dir, 'pages');
  if ((await realpath(sub).catch(() => sub)) !== sub) throw new Error('.secondcoat/pages points outside the project');
  for (const old of await readdir(sub).catch(() => [] as string[])) if (old.endsWith('.css')) await rm(join(sub, old));
  if (pages.length) await mkdir(sub, { recursive: true });
  for (const p of pages) await writeFile(join(sub, basename(p.file)), tokensFile(p.report, p.page), 'utf8');
  return { dir: '.secondcoat/', files: [...Object.keys(files), ...pages.map((p) => 'pages/' + p.file)].map((f) => '.secondcoat/' + f) };
}
