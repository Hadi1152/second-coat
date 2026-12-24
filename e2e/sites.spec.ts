import { mkdtemp, readdir, readFile, rm, cp } from 'node:fs/promises';
import http, { type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { createProxy } from '../packages/cli/src/proxy.js';
import { saveReport } from '../packages/cli/src/export.js';

const fixtures = fileURLToPath(new URL('../fixtures/', import.meta.url));
const SITES = ['plain-css', 'hardcoded', 'tailwind-v3', 'tailwind-v4', 'shadcn', 'rtl-arabic', 'strict-csp', 'data-colors'];
const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.css': 'text/css' };

let work: string;
let overlay: string;
const servers: Server[] = [];
const listen = (s: Server): Promise<number> =>
  new Promise((ok) => s.listen(0, '127.0.0.1', () => { servers.push(s); ok((s.address() as AddressInfo).port); }));

/** The site as its owner runs it. `extra` is a file loaded after its styles. */
async function serve(site: string, extra?: string): Promise<number> {
  return listen(http.createServer(async (req, res) => {
    const path = new URL(req.url!, 'http://x').pathname;
    const name = path === '/' ? 'index.html' : path.slice(1);
    try {
      let body = name === 'extra.css' ? (extra ?? '') : await readFile(join(work, site, name), 'utf8');
      if (extra !== undefined && name.endsWith('.html')) body = body.replace('</head>', '<link rel="stylesheet" href="/extra.css"></head>');
      res.writeHead(200, {
        'content-type': TYPES[extname(name)] ?? 'text/plain',
        ...(site === 'strict-csp' && extra === undefined ? { 'content-security-policy': "default-src 'none'; style-src 'self'" } : {}),
      }).end(body);
    } catch { res.writeHead(404).end(); }
  }));
}
async function proxied(site: string): Promise<string> {
  const port = await serve(site);
  let work_: unknown = null;
  const p = await listen(createProxy({
    work: { read: () => Promise.resolve(work_), write: (w) => { work_ = w; return Promise.resolve(); } },
    target: new URL(`http://localhost:${port}`), overlay, token: 'secret', save: (r) => saveReport(r, join(work, site)),
  }));
  return `http://localhost:${p}/`;
}

test.beforeAll(async () => {
  work = await mkdtemp(join(tmpdir(), 'secondcoat-'));
  await cp(fixtures, work, { recursive: true });
  // The built page script, taken from the published file.
  const { build } = await import('esbuild');
  const out = await build({
    entryPoints: [fileURLToPath(new URL('../packages/overlay/src/boot.ts', import.meta.url))],
    bundle: true, write: false, format: 'iife', target: 'es2022', charset: 'utf8',
  });
  overlay = out.outputFiles[0]!.text;
});
test.afterAll(async () => {
  for (const s of servers) { s.closeAllConnections(); s.close(); }
  await rm(work, { recursive: true, force: true });
});

let errors: string[];
test.beforeEach(({ page }) => {
  errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon|404/.test(m.text())) errors.push(m.text()); });
});
test.afterEach(() => expect(errors).toEqual([]));

const open = async (page: Page, url: string): Promise<void> => {
  await page.goto(url);
  await expect(page.locator('.ideas')).toBeVisible();
};
const key = (page: Page, k: string): Locator => page.locator(`[data-key="${k}"]`);
/** Move a slider to a share of its range, the way a hand does: many small changes, then one last. */
const slide = (page: Page, k: string, to: number): Promise<void> => key(page, k).evaluate((e, f) => {
  const r = e as HTMLInputElement;
  r.value = String(+r.min + (+r.max - +r.min) * f);
  r.dispatchEvent(new Event('input'));
  r.dispatchEvent(new Event('change'));
}, to);
const save = async (page: Page): Promise<void> => {
  await key(page, 'save').click();
  await expect(page.locator('.saved')).toBeVisible();
};
/** All style text of the page, ours excluded. */
const cssText = (page: Page): Promise<string> => page.evaluate(() => [
  ...[...document.styleSheets].flatMap((s) => [...s.cssRules].map((r) => r.cssText)),
  ...[...document.querySelectorAll('body, body *')].map((e) => `${e.localName}.${e.getAttribute('class')} ${e.getAttribute('style') || null}|${e.getAttribute('fill')}|${e.getAttribute('stroke')}`),
  document.documentElement.getAttribute('style') ?? '',
].join('\n'));
const hideBar = (page: Page, hide: boolean): Promise<void> => page.evaluate((h) => {
  document.querySelectorAll<HTMLElement>('[data-secondcoat]').forEach((e) => { e.style.display = h ? 'none' : ''; });
}, hide);
/** Endless animations are never at the same point twice. */
const still = (page: Page): Promise<void> => page.evaluate(() => document.getAnimations().forEach((a) => a.cancel()));
const shot = async (page: Page): Promise<string> => {
  await hideBar(page, true);
  await still(page);
  const png = await page.screenshot({ animations: 'disabled', fullPage: true });
  await hideBar(page, false);
  return png.toString('base64');
};
/** Largest difference in any channel, 0-255. One step is left to the browser's own compositing. */
async function difference(page: Page, a: string, b: string): Promise<number> {
  if (a === b) return 0;
  const blank = await page.context().newPage();
  const max = await blank.evaluate(async ([x, y]) => {
    const read = async (s: string): Promise<ImageData> => {
      const img = new Image();
      img.src = `data:image/png;base64,${s}`;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.width; c.height = img.height;
      const g = c.getContext('2d')!;
      g.drawImage(img, 0, 0);
      return g.getImageData(0, 0, img.width, img.height);
    };
    const [p, q] = [await read(x!), await read(y!)];
    if (p.width !== q.width || p.height !== q.height) return 999;
    let m = 0;
    for (let i = 0; i < p.data.length; i++) m = Math.max(m, Math.abs(p.data[i]! - q.data[i]!));
    return m;
  }, [a, b]);
  await blank.close();
  return max;
}
/** Contrast of every visible text on a plain background, by what the browser really paints. */
const contrasts = (page: Page) => page.evaluate(() => {
  const cv = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
  const rgba = (c: string): number[] => {
    cv.clearRect(0, 0, 1, 1); cv.fillStyle = c; cv.fillRect(0, 0, 1, 1);
    return [...cv.getImageData(0, 0, 1, 1).data];
  };
  const lum = (c: number[]): number => {
    const [r, g, b] = c.map((v) => { const x = v / 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }) as [number, number, number];
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const over = (a: number[], b: number[]): number[] => a.slice(0, 3).map((v, i) => v * (a[3]! / 255) + b[i]! * (1 - a[3]! / 255)).concat(255);
  const out: Record<string, number> = {};
  document.querySelectorAll('body *').forEach((el, i) => {
    if (el.closest('[data-secondcoat]') || ![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim()) || !el.checkVisibility()) return;
    const layers: number[][] = [];
    for (let at: Element | null = el; at; at = at.parentElement) {
      const s = getComputedStyle(at);
      if (s.backgroundImage !== 'none') return;
      const c = rgba(s.backgroundColor);
      if (c[3]! > 0) layers.push(c);
      if (c[3] === 255) break;
    }
    const bg = layers.reduceRight((under, c) => over(c, under), [255, 255, 255, 255]);
    const fg = rgba(getComputedStyle(el).color);
    if (fg[3] === 0) return;
    const [a, b] = [lum(over(fg, bg)), lum(bg)];
    out[`${i} ${el.localName}.${el.getAttribute('class') ?? ''} "${el.textContent!.trim().slice(0, 20)}"`] = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  });
  return out;
});

for (const site of SITES) {
  test(`${site}: recolor, stay readable, restore exactly`, async ({ page }) => {
    await open(page, await proxied(site));
    const css = await cssText(page);
    const before = await shot(page);
    const was = await contrasts(page);
    const width = await page.evaluate(() => document.documentElement.scrollWidth);

    const readable = async (what: string): Promise<void> => {
      for (const [name, ratio] of Object.entries(await contrasts(page))) {
        expect(ratio, `${what}: ${name} was ${was[name]?.toFixed(2)}`).toBeGreaterThanOrEqual(Math.min(4.5, was[name] ?? 4.5) - 0.12);
      }
    };
    await key(page, 'more').click();
    for (const [k, to] of [['hue', 0.1], ['power', 1], ['warmth', 1], ['hue', 0.5], ['depth', 0], ['warmth', 0], ['hue', 0.8], ['power', 0.1], ['depth', 1]] as const) {
      await slide(page, k, to);
      await readable(`${k} ${to}`);
    }
    await slide(page, 'freedom', 1);
    for (let i = 0; i < 4; i++) { await key(page, `idea-${i}`).click(); await readable(`idea ${i}`); }
    expect(await shot(page)).not.toBe(before);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await key(page, 'reset').click();
    expect(await cssText(page)).toBe(css);
    const after = await shot(page);
    expect(await difference(page, before, after)).toBeLessThanOrEqual(1);
  });

  test(`${site}: the saved file alone gives the same picture`, async ({ page }) => {
    await open(page, await proxied(site));
    await slide(page, 'hue', 0.42);
    await slide(page, 'warmth', 0.8);
    await save(page);
    await page.mouse.move(0, 0);
    const seen = await shot(page);
    const css = await readFile(join(work, site, '.secondcoat/tokens.css'), 'utf8') + await readFile(join(work, site, '.secondcoat/pages/home.css'), 'utf8').catch(() => '');
    await page.goto(`http://localhost:${await serve(site, css)}/`);
    await still(page);
    const alone = await page.screenshot({ animations: 'disabled', fullPage: true });
    expect(await difference(page, seen, alone.toString('base64'))).toBeLessThanOrEqual(1);
  });
}

test('five systems keep five colors, and the brand moves', async ({ page }) => {
  await open(page, await proxied('data-colors'));
  const read = () => page.evaluate(() => ({
    dots: [...document.querySelectorAll('.dot')].map((e) => getComputedStyle(e).backgroundColor),
    legend: [...document.querySelectorAll('.legend i')].map((e) => getComputedStyle(e).backgroundColor),
    bars: [...document.querySelectorAll('rect')].map((e) => getComputedStyle(e).fill),
    brand: getComputedStyle(document.querySelector('.b')!).backgroundColor,
  }));
  const was = await read();
  const brands = new Set([was.brand]);
  for (let i = 0; i < 6; i++) {
    await slide(page, 'hue', i / 6);
    const now = await read();
    expect([new Set(now.dots).size, new Set(now.legend).size, new Set(now.bars).size]).toEqual([5, 4, 3]);
    brands.add(now.brand);
  }
  expect(brands.size).toBeGreaterThan(4);
});

test('decoration: gradients and glow can be turned off', async ({ page }) => {
  await open(page, await proxied('hardcoded'));
  await key(page, 'more').click();
  const cta = page.locator('.cta');
  const image = () => cta.evaluate((e) => getComputedStyle(e).backgroundImage.match(/rgba?\([^)]*\)/g)!);
  const [a, b] = await image();
  expect(a).not.toBe(b);
  await key(page, 'gradients').click();
  const [c, d] = await image();
  expect(c).toBe(d);
  await key(page, 'glow').click();
  expect(await cta.evaluate((e) => getComputedStyle(e).boxShadow)).toBe('none');
});

test('work survives a page change, a reload, hiding, and a new browser', async ({ page, browser }) => {
  const url = await proxied('plain-css');
  await open(page, url);
  const brand = (p: Page = page) => p.locator('.btn').first().evaluate((e) => getComputedStyle(e).backgroundColor);
  const own = await brand();
  await slide(page, 'hue', 0.1);
  const color = await brand();
  expect(color).not.toBe(own);
  await key(page, 'hide').click(); // hidden: the page is an ordinary page again, in the new colors
  await expect(page.locator('.tab')).toBeVisible();
  await page.getByRole('link', { name: 'About' }).click();
  await expect(page.locator('h1')).toHaveText('About Ledger');
  await expect(page.locator('.tab')).toBeVisible();
  expect(await brand()).toBe(color);
  await page.keyboard.press('Alt+1');
  await expect(page.locator('.ideas')).toBeVisible();
  await page.reload();
  await expect(page.locator('.ideas')).toBeVisible();
  expect(await brand()).toBe(color);
  await page.waitForTimeout(450); // written a moment after the last change
  const other = await browser.newContext();
  const later = await other.newPage();
  await open(later, url);
  expect(await brand(later)).toBe(color);
  await key(later, 'reset').click();
  expect(await brand(later)).toBe(own);
  await other.close();
});

test('switching does not replay entrance effects', async ({ page }) => {
  await open(page, await proxied('hardcoded'));
  await page.evaluate(() => {
    const s = document.createElement('style');
    s.textContent = '@keyframes rise{from{opacity:0}to{opacity:1}} h1{animation:rise .2s both}';
    document.head.append(s);
  });
  await page.waitForTimeout(900);
  for (const i of [0, 1, 2]) {
    await key(page, `idea-${i}`).click();
    expect(await page.locator('h1').evaluate((e) => getComputedStyle(e).opacity)).toBe('1');
  }
});

for (const site of SITES) {
  test(`${site}: every suggestion keeps the depth and the contrast of the page`, async ({ page }) => {
    await open(page, await proxied(site));
    const was = await contrasts(page);
    const ground = (): Promise<number> => page.evaluate(() => {
      const cv = document.createElement('canvas').getContext('2d')!;
      cv.fillStyle = 'white'; cv.fillRect(0, 0, 1, 1);
      for (const e of [document.documentElement, document.body]) { cv.fillStyle = getComputedStyle(e).backgroundColor; cv.fillRect(0, 0, 1, 1); }
      const [r, g, b] = cv.getImageData(0, 0, 1, 1).data;
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    });
    const depth = await ground();
    const n = await page.locator('.idea').count();
    expect(n).toBe(8);
    for (let i = 0; i < n; i++) {
      await key(page, `idea-${i}`).click();
      expect(Math.abs((await ground()) - depth)).toBeLessThan(9);
      for (const [what, ratio] of Object.entries(await contrasts(page))) {
        expect(ratio, `${what} was ${was[what]?.toFixed(2)}`).toBeGreaterThanOrEqual(Math.min(was[what]! - 0.15, Math.max(4.5, was[what]! * 0.85)) - 0.15);
      }
    }
  });
}

test('a page that grows keeps its colors', async ({ page }) => {
  await open(page, await proxied('tailwind-v4'));
  await page.evaluate(() => { document.body.classList.remove('bg-gray-50'); document.body.style.background = 'white'; });
  await slide(page, 'hue', 0.1);
  const read = () => page.evaluate(() => ['h2', 'p', 'main a', 'header a:last-child'].map((s) => getComputedStyle(document.querySelector(s)!).color));
  const before = await read();
  await page.keyboard.press('Alt+1');
  await page.hover('header a:last-child');
  await page.evaluate(() => {
    const grid = document.querySelector('.grid')!;
    for (let i = 0; i < 9; i++) grid.append(grid.children[0]!.cloneNode(true));
  });
  await page.waitForTimeout(500);
  expect(await read()).toEqual(before);
});

test('styles that arrive later are recolored too', async ({ page }) => {
  await open(page, await proxied('plain-css'));
  await slide(page, 'hue', 0.1);
  await page.evaluate(() => {
    const s = document.createElement('style');
    s.textContent = '.late-box{background:#6366f1;color:#fff;padding:9px}';
    document.head.append(s);
    document.querySelector('main')!.insertAdjacentHTML('beforeend', '<button class="late-box">New</button>');
  });
  const same = () => page.evaluate(() => getComputedStyle(document.querySelector('.late-box')!).backgroundColor === getComputedStyle(document.querySelector('.btn')!).backgroundColor);
  await expect.poll(same).toBe(true);
});

test('text on a color the page mixes itself stays readable, on screen and in the file', async ({ page }) => {
  await open(page, await proxied('plain-css'));
  await page.evaluate(() => {
    document.head.insertAdjacentHTML('beforeend', '<style>:root{--tag:#c7d2fe}.mix{background:color-mix(in srgb,#1e1b4b 92%,#6366f1);padding:9px}.mix span{color:var(--tag)}</style>');
    document.querySelector('main')!.insertAdjacentHTML('beforeend', '<p class="mix"><span>Mixed</span></p>');
  });
  await page.waitForTimeout(400);
  await page.locator('.card .btn').first().evaluate((e) => { e.scrollIntoView({ block: 'start' }); scrollBy(0, -60); });
  const b = (await page.locator('.card .btn').first().boundingBox())!;
  await page.mouse.click(b.x + 5, b.y + b.height / 2);
  await page.getByRole('button', { name: 'Background', exact: true }).click();
  for (const color of ['#14532d', '#7c2d12', '#ffffff']) {
    await page.locator('.hex').fill(color);
    await page.locator('.hex').press('Enter');
    for (const way of [0, 1, 2]) {
      await page.locator('.way').nth(way).click();
      const [, r] = Object.entries(await contrasts(page)).find(([what]) => /"Mixed"/.test(what))!;
      expect(r, `${color} ${way}`).toBeGreaterThanOrEqual(4.4);
    }
  }
});

test.describe('coloring by hand', () => {
  const start = async (page: Page, site: string): Promise<void> => {
    await open(page, await proxied(site));
  };
  /** Where a person would click. A clear sheet lies over the page while picking. */
  const pick = async (page: Page, what: Locator, at?: { x: number; y: number }): Promise<void> => {
    await what.evaluate((e) => { e.scrollIntoView({ block: 'start' }); scrollBy(0, -40); });
    const b = (await what.boundingBox())!;
    const [x, y] = [b.x + (at?.x ?? b.width / 2), b.y + (at?.y ?? b.height / 2)];
    // Under the panel? Then a person moves the panel first.
    const tool = (await page.getByRole('region').boundingBox())!;
    if (x > tool.x && x < tool.x + tool.width && y > tool.y && y < tool.y + tool.height && page.viewportSize()!.width > 640) {
      const name = (await page.getByRole('region').locator('header strong').boundingBox())!;
      await page.mouse.move(name.x + 6, name.y + 6);
      await page.mouse.down();
      await page.mouse.move(x > 500 ? 30 : 1200, tool.y + 20, { steps: 3 });
      await page.mouse.up();
    }
    await page.mouse.click(x, y);
  };
  const bg = (page: Page, s: string, n = 0) => page.locator(s).nth(n).evaluate((e) => getComputedStyle(e).backgroundColor);
  const ink = (page: Page, s: string, n = 0) => page.locator(s).nth(n).evaluate((e) => getComputedStyle(e).color);
  const hex = async (page: Page, v: string): Promise<void> => { await page.locator('.hex').fill(v); await page.locator('.hex').press('Enter'); };

  test('a hex on a button changes every button, and its text stays readable', async ({ page }) => {
    await start(page, 'plain-css');
    await pick(page, page.locator('.card .btn').first());
    await page.getByRole('button', { name: 'Background', exact: true }).click();
    await hex(page, '#ffd400');
    expect(await bg(page, '.btn', 0)).toBe('rgb(255, 212, 0)');
    expect(await bg(page, '.btn', 1)).toBe('rgb(255, 212, 0)');
    expect(await bg(page, '.btn.danger')).toBe('rgb(220, 38, 38)');
    expect(await ink(page, '.btn.danger')).toBe('rgb(255, 255, 255)');
    for (const [what, r] of Object.entries(await contrasts(page))) if (/"(Open|New invoice)"/.test(what)) expect(r, what).toBeGreaterThanOrEqual(4.5);
  });

  test('hovering while picking shows the real color, and the hover shade follows the new one', async ({ page }) => {
    await start(page, 'plain-css');
    await pick(page, page.locator('.card .btn').first());
    await expect(page.locator('.hex')).toHaveValue('#6366f1'); // not the hover color
    await hex(page, '#0f766e');
    await page.keyboard.press('Alt+1');
    await page.locator('.card .btn').first().hover();
    await page.waitForTimeout(400);
    const [r, g, b] = (await bg(page, '.card .btn')).match(/\d+/g)!.map(Number) as [number, number, number];
    expect(g).toBeGreaterThan(r);
    expect(g).toBeGreaterThanOrEqual(b);
    expect([r, g, b]).not.toEqual([15, 118, 110]);
  });

  test('only here changes one element', async ({ page }) => {
    await start(page, 'plain-css');
    await pick(page, page.locator('.card').nth(1), { x: 5, y: 5 });
    await page.getByRole('button', { name: 'Only this' }).click();
    await hex(page, '#102030');
    expect(await bg(page, '.card', 1)).toBe('rgb(16, 32, 48)');
    expect(await bg(page, '.card', 0)).toBe('rgb(255, 255, 255)');
    for (const [what, r] of Object.entries(await contrasts(page))) if (/"(April|Draft|Edit)"/.test(what)) expect(r, what).toBeGreaterThanOrEqual(4.4);
    await page.locator('[data-key=undo]').click();
    expect(await bg(page, '.card', 1)).toBe('rgb(255, 255, 255)');
  });

  test('an unreadable choice is respected, called out, and fixed with one click', async ({ page }) => {
    await start(page, 'plain-css');
    await pick(page, page.locator('.lead'), { x: 5, y: 8 });
    await page.getByRole('button', { name: 'Text', exact: true }).click();
    await hex(page, 'e8eef4');
    expect(await ink(page, '.lead')).toBe('rgb(232, 238, 244)');
    await expect(page.locator('.hard')).toBeVisible();
    expect(await page.locator('.fixes button').count()).toBeGreaterThanOrEqual(2);
    await key(page, 'fix-0').click();
    await expect(page.locator('.hard')).toHaveCount(0);
    for (const [what, r] of Object.entries(await contrasts(page))) if (/\.lead/.test(what)) expect(r, what).toBeGreaterThanOrEqual(4.45);
    await hex(page, 'banana');
    await expect(page.locator('.hex')).toHaveAttribute('aria-invalid', 'true');
  });

  test('suggestions apply, the page does not react to picking clicks', async ({ page }) => {
    await start(page, 'plain-css');
    await pick(page, page.getByRole('link', { name: 'About' }));
    await expect(page.locator('h1')).toHaveText('Invoices you can read');
    await key(page, 'suit-0').click();
    await expect(page.locator('.hard')).toHaveCount(0);
    await page.keyboard.press('Alt+1'); // hidden: links work again
    await page.getByRole('link', { name: 'About' }).click();
    await expect(page.locator('h1')).toHaveText('About Ledger');
    await expect(page.locator('.tab')).toBeVisible();
  });

  test('hand edits are saved, and the file alone shows them', async ({ page }) => {
    await start(page, 'tailwind-v3');
    await pick(page, page.getByText('Sign up'));
    await page.getByRole('button', { name: 'Background', exact: true }).click();
    await hex(page, '#0f766e');
    await page.getByRole('button', { name: 'Text', exact: true }).click();
    await page.getByRole('button', { name: 'Only this' }).click();
    await hex(page, '#ffd9a0'); // the same element twice: background everywhere, text only here
    await pick(page, page.getByText('Drag anything'));
    await page.getByRole('button', { name: 'Text', exact: true }).click();
    await page.getByRole('button', { name: 'Only this' }).click();
    await hex(page, '#7c2d12');
    await save(page);
    await page.mouse.move(0, 0);
    const seen = await shot(page);
    const css = await readFile(join(work, 'tailwind-v3/.secondcoat/tokens.css'), 'utf8');
    expect(css).toContain('#7c2d12 !important; /* by hand */');
    await page.goto(`http://localhost:${await serve('tailwind-v3', css)}/`);
    const alone = await page.screenshot({ animations: 'disabled', fullPage: true });
    expect(await difference(page, seen, alone.toString('base64'))).toBeLessThanOrEqual(1);
  });

  const BUTTON: Record<string, string> = {
    'plain-css': '.card .btn', hardcoded: 'button, .btn, a[class*=btn]', 'tailwind-v3': 'text=Sign up', 'rtl-arabic': 'button, .btn, a[class*=btn]', shadcn: 'button',
  };
  for (const [site, where] of Object.entries(BUTTON)) {
    test(`${site}: the page follows a color three ways, readable each time, and undo brings it back`, async ({ page }) => {
      await start(page, site);
      const before = await contrasts(page);
      const first = await cssText(page);
      await pick(page, page.locator(where).first());
      await page.getByRole('button', { name: 'Background', exact: true }).click();
      await hex(page, '#0b7a5e');
      const set = await page.locator('.hex').inputValue();
      const looks = new Set([await cssText(page)]);
      const ways = page.locator('.way');
      await expect(ways).toHaveCount(4);
      await expect(page.locator('[data-key=way-none]')).toHaveAttribute('aria-pressed', 'true');
      for (const key of ['family', 'pair', 'star']) {
        await page.locator(`[data-key=way-${key}]`).click();
        await expect(page.locator(`[data-key=way-${key}]`)).toHaveAttribute('aria-pressed', 'true');
        await expect(page.locator('.hex')).toHaveValue(set); // the chosen color itself never moves
        looks.add(await cssText(page));
        for (const [what, r] of Object.entries(await contrasts(page))) {
          const had = before[what] ?? 0;
          expect(r, `${key}: ${what} had ${had}`).toBeGreaterThanOrEqual(Math.min(4.35, had * 0.85));
        }
      }
      expect(looks.size).toBe(4);
      for (let i = 0; i < 4; i++) await page.locator('[data-key=undo]').click();
      expect(await cssText(page)).toBe(first);
    });
  }

  test('following survives a reload, moves with the color, and is what gets saved', async ({ page }) => {
    await start(page, 'tailwind-v3');
    await pick(page, page.getByText('Sign up'));
    await page.getByRole('button', { name: 'Background', exact: true }).click();
    await hex(page, '#b4470f');
    await page.locator('[data-key=way-family]').click();
    const orange = await bg(page, 'body');
    await page.reload();
    await expect(page.locator('.ideas')).toBeVisible();
    expect(await bg(page, 'body')).toBe(orange);
    await pick(page, page.getByText('Sign up'));
    await page.getByRole('button', { name: 'Background', exact: true }).click();
    await expect(page.locator('[data-key=way-family]')).toHaveAttribute('aria-pressed', 'true');
    await hex(page, '#0f5f9e');
    expect(await bg(page, 'body')).not.toBe(orange); // still following, now a blue
    await save(page);
    await page.mouse.move(0, 0);
    const seen = await shot(page);
    const css = await readFile(join(work, 'tailwind-v3/.secondcoat/tokens.css'), 'utf8');
    await page.goto(`http://localhost:${await serve('tailwind-v3', css)}/`);
    const alone = await page.screenshot({ animations: 'disabled', fullPage: true });
    expect(await difference(page, seen, alone.toString('base64'))).toBeLessThanOrEqual(1);
  });

  test('one section, with a plain background or a gradient', async ({ page }) => {
    await start(page, 'plain-css');
    const lead = page.locator('.lead');
    await page.evaluate(() => {
      const make = (id: string, style: string): void => {
        const s = document.createElement('section');
        s.id = id;
        s.style.cssText = `padding:60px;${style}`;
        s.innerHTML = '<p>Inside</p>';
        document.querySelector('main, body')!.append(s);
      };
      make('plain', '');
      make('fade', 'background:linear-gradient(#ffffff,#dfe7ff)');
    });
    await expect(lead).toBeVisible();
    await page.waitForTimeout(400); // the page is read again
    const ground = await bg(page, 'body');
    await pick(page, page.locator('#plain'), { x: 9, y: 9 });
    await expect(page.getByRole('button', { name: 'This section' })).toHaveAttribute('aria-pressed', 'true');
    await hex(page, '#12382a');
    expect(await bg(page, '#plain')).toBe('rgb(18, 56, 42)');
    expect(await bg(page, 'body')).toBe(ground);
    await pick(page, page.locator('#fade'), { x: 9, y: 9 });
    await hex(page, '#12382a');
    expect(await page.locator('#fade').evaluate((e) => [getComputedStyle(e).backgroundColor, getComputedStyle(e).backgroundImage])).toEqual(['rgb(18, 56, 42)', 'none']);
    for (const [what, r] of Object.entries(await contrasts(page))) if (/Inside/.test(what)) expect(r, what).toBeGreaterThanOrEqual(4.4);
    await page.locator('[data-key=undo]').click();
    expect(await page.locator('#fade').evaluate((e) => getComputedStyle(e).backgroundImage)).toContain('gradient');
  });
});

test.describe('all pages in one save', () => {
  const PAGES = ['', 'about.html', 'menu.html', 'blog/one.html'];
  /** The site with the saved files loaded the way the prompt says: tokens.css everywhere, a page's own file after it. */
  const withFiles = async (): Promise<string> => {
    const dir = join(work, 'many-pages');
    const own = new Map<string, string>();
    for (const f of await readdir(join(dir, '.secondcoat/pages'))) {
      const css = await readFile(join(dir, '.secondcoat/pages', f), 'utf8');
      own.set(/Only for the page (\S+)/.exec(css)![1]!, css);
    }
    const tokens = await readFile(join(dir, '.secondcoat/tokens.css'), 'utf8');
    const port = await listen(http.createServer(async (req, res) => {
      const path = new URL(req.url!, 'http://x').pathname;
      try {
        let body = await readFile(join(dir, path === '/' ? 'index.html' : path.slice(1)), 'utf8');
        if (!path.endsWith('.css')) body = body.replace('</head>', `<style>${tokens}</style><style>${own.get(path) ?? ''}</style></head>`);
        res.writeHead(200, { 'content-type': path.endsWith('.css') ? 'text/css' : 'text/html' }).end(body);
      } catch { res.writeHead(404).end(); }
    }));
    return `http://localhost:${port}/`;
  };

  test('every page is saved, looks as it did in the tool, and nothing risky is opened', async ({ page }) => {
    const asked: string[] = [];
    page.on('request', (r) => asked.push(new URL(r.url()).pathname));
    const url = await proxied('many-pages');
    await open(page, url);
    await slide(page, 'hue', 0.08);
    await slide(page, 'warmth', 0.9);
    await key(page, 'save').click();
    await expect(page.locator('.saved .count')).toHaveText('4 pages saved together.', { timeout: 20_000 });
    await expect(page.locator('.saved')).toContainText('did not open'); // the dead link
    await expect(page.locator('.saved')).toContainText('/gone.html');
    expect(asked).not.toContain('/logout');
    expect(asked).not.toContain('/price-list.pdf');
    expect(await page.locator('iframe').count()).toBe(0);
    expect((await readdir(join(work, 'many-pages/.secondcoat/pages'))).sort()).toContain('about.css');

    const alone = await withFiles();
    const second = await page.context().newPage();
    for (const p of PAGES) {
      await open(page, url + p);
      await page.mouse.move(0, 0);
      const seen = await shot(page);
      await second.goto(alone + p);
      const got = await second.screenshot({ animations: 'disabled', fullPage: true });
      expect(await difference(page, seen, got.toString('base64')), p || 'home').toBeLessThanOrEqual(1);
    }
  });

  test('a change on one page only is there when saving from another, and goes when it goes', async ({ page }) => {
    const url = await proxied('many-pages');
    await open(page, url + 'menu.html');
    const h1 = (await page.locator('main h1').boundingBox())!;
    await page.mouse.click(h1.x + 20, h1.y + h1.height / 2);
    await expect(page.locator('.hex')).toBeVisible();
    await page.getByRole('button', { name: 'Text', exact: true }).click();
    await page.getByRole('button', { name: 'Only this' }).click();
    await page.locator('.hex').fill('#b00020');
    await page.locator('.hex').press('Enter');
    await page.locator('.hex').blur();
    await expect(page.locator('main h1')).toHaveCSS('color', 'rgb(176, 0, 32)');
    await page.waitForTimeout(400);
    await open(page, url + 'about.html');
    await slide(page, 'hue', 0.5);
    await key(page, 'save').click();
    await expect(page.locator('.saved .count')).toBeVisible({ timeout: 20_000 });
    const menu = join(work, 'many-pages/.secondcoat/pages/menu.css');
    expect(await readFile(menu, 'utf8')).toContain('#b00020 !important; /* by hand */');
    for (const f of await readdir(join(work, 'many-pages/.secondcoat/pages'))) if (f !== 'menu.css') expect(await readFile(join(work, 'many-pages/.secondcoat/pages', f), 'utf8')).not.toContain('#b00020');
  });
});

test.describe('hard to read, all at once', () => {
  const colors = (page: Page) => page.evaluate(() => Object.fromEntries(['#f1', '#f2', '#f3', '.on-accent', '.thin', '#on-photo', '#on-veil', '.big', '.fade', '[disabled]'].map((s) => [s, getComputedStyle(document.querySelector(s)!).color])));

  test('finds them, shows the fix, leaves the rest alone, and undoes in one step', async ({ page }) => {
    await open(page, await proxied('hard-to-read'));
    const was = await colors(page);
    const first = await cssText(page);
    await expect(page.locator('.notice')).toContainText('5 texts are hard to read');
    await key(page, 'mend').click();
    await expect(page.locator('.mend')).not.toHaveCount(0);
    const now = await colors(page);
    for (const s of ['#f1', '#f2', '.on-accent', '.thin', '.fade']) expect(now[s], s).not.toBe(was[s]);
    // On a photo nobody can tell. On the veil, large, disabled or on the dark card there was nothing wrong.
    for (const s of ['#on-photo', '#on-veil', '.big', '[disabled]', '#f3']) expect(now[s], s).toBe(was[s]);
    await expect(page.locator('.body')).toContainText('1 more on a picture');
    for (const [what, r] of Object.entries(await contrasts(page))) if (/Updated|Only you|Export|Half/.test(what)) expect(r, what).toBeGreaterThanOrEqual(4.4);

    // One of them back as it was.
    const row = page.locator('.mend', { hasText: 'Export' });
    await row.click();
    expect((await colors(page))['.on-accent']).toBe(was['.on-accent']);
    await row.click();
    await key(page, 'mend-back').click();
    expect(await cssText(page)).toBe(first);

    await expect(page.locator('.notice')).toBeVisible();
    await key(page, 'mend').click();
    await key(page, 'mend-all').click();
    await expect(key(page, 'save')).toBeEnabled();
    await page.waitForTimeout(600);
    await expect(page.locator('.notice')).toHaveCount(0);
    await save(page);
    await key(page, 'go-on').click();
    await key(page, 'undo').click();
    expect(await cssText(page)).toBe(first);
  });

  for (const site of SITES) {
    test(`${site}: after fixing, no text is worse and none is left hard`, async ({ page }) => {
      await open(page, await proxied(site));
      const before = await contrasts(page);
      await page.waitForTimeout(700);
      if ((await page.locator('.notice').count()) === 0) return;
      await key(page, 'mend').click();
      const go = key(page, 'mend-all');
      if (await go.isDisabled()) return;
      await go.click();
      for (const [what, r] of Object.entries(await contrasts(page))) expect(r, `${what} had ${before[what]}`).toBeGreaterThanOrEqual(Math.min(before[what] ?? 0, 4.4) - 0.1);
      await page.waitForTimeout(700);
      await expect(page.locator('.notice')).toHaveCount(0);
    });
  }
});
