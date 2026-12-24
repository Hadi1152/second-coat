import { describe, expect, it } from 'vitest';
import { createQueue, MOST } from '../src/pages.js';

describe('which pages to open', () => {
  it('one page under three addresses is one page', () => {
    const q = createQueue('/index.html', ['/about']);
    q.add(['/', '/about/', '/about/index.html', '/menu.html']);
    expect([q.next(), q.next(), q.next()]).toEqual(['/about', '/menu.html', null]);
  });
  it('a few of many alike, unless they were visited', () => {
    const q = createQueue('/', ['/blog/9']);
    q.add(Array.from({ length: 8 }, (_, i) => `/blog/${i}`));
    const got: string[] = [];
    for (let p = q.next(); p; p = q.next()) got.push(p);
    expect(got).toEqual(['/blog/9', '/blog/0', '/blog/1']);
  });
  it('stops at a number, and says how many are left', () => {
    const q = createQueue('/', []);
    q.add(Array.from({ length: MOST + 6 }, (_, i) => `/p${i}`));
    let n = 0;
    while (q.next()) n++;
    expect([n, q.left]).toEqual([MOST, 6]);
  });
});
