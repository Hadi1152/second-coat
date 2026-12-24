import { describe, expect, it } from 'vitest';
import type { Report } from '../src/export.js';
import { fileNames, mergeReports } from '../src/merge.js';

const report = (page: string, more: Partial<Report> = {}): Report => ({
  page, app: false, roles: [], variables: [], literals: [], rules: [], keyframes: [], overrides: [], kept: [], blockedSheets: 0, ...more,
});
const v = (name: string, to: string) => ({ name, selector: ':root', conditions: [], from: '#000', to });
const rule = (selector: string, value: string, here = false) => ({ selector, conditions: [], prop: 'color', value, important: false, ...(here ? { here } : {}) });

describe('many pages, one result', () => {
  it('leaves a single page exactly as it is', () => {
    const r = report('/', { variables: [v('--a', 'red')] });
    expect(mergeReports([r])).toEqual({ shared: r, pages: [] });
  });

  it('on plain pages, a name with two values belongs to each page', () => {
    const { shared, pages } = mergeReports([
      report('/', { variables: [v('--a', 'red'), v('--b', 'blue')] }),
      report('/about.html', { variables: [v('--a', 'green'), v('--b', 'blue')] }),
      report('/none.html', { variables: [v('--b', 'blue')] }),
    ]);
    expect(shared.variables.map((x) => x.name)).toEqual(['--b']);
    expect(pages.map((p) => [p.file, p.report.variables.map((x) => x.to)])).toEqual([['home.css', ['red']], ['about.css', ['green']]]);
  });

  it('in an app, one value for each everywhere, in an order that suits every page', () => {
    const { shared, pages } = mergeReports([
      report('/', { app: true, rules: [rule('.a', '1'), rule('.c', '3')] }),
      report('/x', { app: true, rules: [rule('.a', '9'), rule('.b', '2'), rule('.c', '3'), rule('body > p', '4', true)] }),
    ]);
    expect(shared.rules.map((x) => x.selector + x.value)).toEqual(['.a1', '.b2', '.c3']);
    expect(pages).toHaveLength(1);
    expect(pages[0]!.report.rules.map((x) => x.selector)).toEqual(['body > p']);
  });

  it('single elements stay with their page', () => {
    const o = { selector: 'main > p', prop: 'color', value: '#111', why: 'by hand' };
    const { shared, pages } = mergeReports([report('/', { app: true, overrides: [o] }), report('/x', { app: true })]);
    expect(shared.overrides).toEqual([]);
    expect(pages.map((p) => p.page)).toEqual(['/']);
  });

  it('says which page a written color is for when it became two', () => {
    const l = (to: string) => ({ from: '#abc', to, kind: 'text', places: ['p'] });
    const { shared } = mergeReports([report('/', { literals: [l('#111')] }), report('/x', { literals: [l('#222')] })]);
    expect(shared.literals.map((x) => [x.to, x.kind])).toEqual([['#111', 'text, on /'], ['#222', 'text, on /x']]);
  });

  it('gives every page a file name that works on Windows too', () => {
    expect(fileNames(['/', '/index.html', '/blog/First Post.html', '/con', '/من-نحن', '/a/b', '/a-b', '/../../etc/passwd']))
      .toEqual(['home.css', 'home-2.css', 'blog-first-post.css', 'con-page.css', 'page-5.css', 'a-b.css', 'a-b-2.css', 'etc-passwd.css']);
  });
});
