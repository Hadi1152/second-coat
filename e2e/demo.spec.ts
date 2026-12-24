import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';

const FILE = 'file://' + fileURLToPath(new URL('../dist/demo.html', import.meta.url));
let errors: string[];
test.beforeEach(async ({ page }) => {
  errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(FILE);
  await expect(page.locator('.ideas')).toBeVisible();
});
test.afterEach(() => expect(errors).toEqual([]));

const key = (page: Page, k: string) => page.locator(`[data-key="${k}"]`);
const tool = (page: Page) => page.getByRole('region');
const colors = (page: Page): Promise<string> => page.evaluate(() => document.querySelector('#stage > div')!.getAttribute('style') ?? '');
const slide = (page: Page, k: string, to: number): Promise<void> => key(page, k).evaluate((e, f) => {
  const r = e as HTMLInputElement;
  r.value = String(+r.min + (+r.max - +r.min) * f);
  r.dispatchEvent(new Event('input'));
  r.dispatchEvent(new Event('change'));
}, to);
/** Contrast of every text on a plain background. */
const texts = (page: Page): Promise<[string, number][]> => page.evaluate(() => {
  const nums = (s: string): number[] => (s.match(/[\d.]+/g) ?? []).map(Number);
  const lum = (c: number[]): number => {
    const [r, g, b] = c.slice(0, 3).map((x) => { x /= 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }) as [number, number, number];
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const out: [string, number][] = [];
  for (const e of document.querySelectorAll('#stage *')) {
    if (e.closest('svg') || ![...e.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim()) || !e.checkVisibility()) continue;
    const s = getComputedStyle(e);
    if (s.backgroundClip === 'text') continue;
    for (let at: Element | null = e; at; at = at.parentElement) {
      const b = getComputedStyle(at);
      if (b.backgroundImage !== 'none') break;
      const v = nums(b.backgroundColor);
      if (v.length === 4 && v[3] !== 1) continue;
      const [x, y] = [lum(nums(s.color)), lum(v)];
      out.push([e.textContent!.trim().slice(0, 24), (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)]);
      break;
    }
  }
  return out;
});

for (const site of ['wheel', 'pulse', 'kiln']) {
  test(`${site}: everything stays readable, whatever is chosen`, async ({ page }) => {
    await page.click(`[data-site=${site}]`);
    const was = new Map(await texts(page));
    const start = await colors(page);
    const check = async (what: string): Promise<void> => {
      for (const [t, r] of await texts(page)) expect(r, `${what}: ${t}`).toBeGreaterThanOrEqual(Math.min(4.45, (was.get(t) ?? 4.5) - 0.15));
    };
    for (const f of [0, 0.5, 1]) {
      await slide(page, 'freedom', f);
      await key(page, 'another').click();
      await expect(page.locator('.idea')).toHaveCount(8);
      for (let i = 0; i < 8; i++) { await key(page, `idea-${i}`).click(); await check(`idea ${i} at ${f}`); }
    }
    await key(page, 'more').click();
    for (let i = 0; i < 20; i++) {
      const axis = ['hue', 'power', 'warmth', 'depth'][i % 4]!;
      await slide(page, axis, (i * 0.37) % 1);
      await check(`${axis} ${i}`);
    }
    await key(page, 'reset').click();
    expect(await colors(page)).toBe(start);
  });
}

test('one drag is one step back, and forward again', async ({ page }) => {
  const first = await colors(page);
  const r = (await key(page, 'hue').boundingBox())!;
  await page.mouse.move(r.x + r.width * 0.7, r.y + r.height / 2);
  await page.mouse.down();
  for (let i = 0; i < 10; i++) await page.mouse.move(r.x + r.width * (0.7 - i * 0.04), r.y + r.height / 2);
  await page.mouse.up();
  const second = await colors(page);
  expect(second).not.toBe(first);
  await page.keyboard.press('Control+z');
  expect(await colors(page)).toBe(first);
  await page.keyboard.press('Control+Shift+z');
  expect(await colors(page)).toBe(second);
});

test('hidden by accident: the keyboard or the tab brings it back, with everything in place', async ({ page }) => {
  await key(page, 'idea-2').click();
  const chosen = await colors(page);
  await key(page, 'hide').click();
  await expect(tool(page)).toBeHidden();
  expect(await colors(page)).toBe(chosen);
  await page.locator('.tab').click();
  await expect(tool(page)).toBeVisible();
  await page.keyboard.press('Alt+1');
  await expect(tool(page)).toBeHidden();
  await page.reload();
  await expect(page.locator('.tab')).toBeVisible();
  expect(await colors(page)).toBe(chosen);
  await page.keyboard.press('Alt+1');
  await expect(tool(page)).toBeVisible();
  expect(await colors(page)).toBe(chosen);
});

test('press and hold shows the original', async ({ page }) => {
  const own = await colors(page);
  await key(page, 'idea-1').click();
  const chosen = await colors(page);
  await key(page, 'eye').scrollIntoViewIfNeeded();
  const r = (await key(page, 'eye').boundingBox())!;
  await page.mouse.move(r.x + 9, r.y + 9);
  await page.mouse.down();
  expect(await colors(page)).toBe(own);
  await page.mouse.up();
  expect(await colors(page)).toBe(chosen);
});

test('one thing on the page: this one, all like it, and the page with it', async ({ page }) => {
  await page.click('[data-site=kiln]');
  const buy = page.locator('#stage .bt');
  const bg = () => buy.evaluateAll((a) => a.map((e) => getComputedStyle(e).backgroundColor));
  // The last one: on a computer the panel lies over the first.
  await buy.nth(2).evaluate((e) => { e.scrollIntoView({ block: 'start' }); scrollBy(0, -80); });
  const spot = (await buy.nth(2).boundingBox())!;
  await page.mouse.click(spot.x + 6, spot.y + spot.height / 2);
  await key(page, 'slot-background').click();
  // The panel covers half of a phone: what is being colored must stay in sight.
  const [thing, box] = [(await buy.nth(2).boundingBox())!, (await tool(page).boundingBox())!];
  expect(thing.y).toBeGreaterThanOrEqual(0);
  expect(thing.y + thing.height <= box.y || thing.x >= box.x + box.width || thing.x + thing.width <= box.x).toBe(true);
  await key(page, 'one').click();
  await page.locator('.hex').fill('#ffcf33');
  await page.locator('.hex').press('Enter');
  expect((await bg())[2]).toBe('rgb(255, 207, 51)');
  expect((await bg())[0]).not.toBe('rgb(255, 207, 51)');
  expect(await buy.nth(2).evaluate((e) => getComputedStyle(e).color)).not.toBe('rgb(255, 255, 255)'); // unreadable on yellow
  await key(page, 'undo').click();
  await key(page, 'all').click();
  await slide(page, 'p-hue', 0.1);
  const all = await bg();
  expect(new Set(all).size).toBe(1);
  const looks = new Set<string>();
  for (const w of ['family', 'pair', 'star', 'none']) {
    await key(page, 'way-' + w).click();
    looks.add(await colors(page));
    expect((await bg())[0]).toBe(all[0]); // the chosen color itself never moves
  }
  expect(looks.size).toBe(4);
  await key(page, 'way-family').click();
  const followed = await colors(page);
  await slide(page, 'p-hue', 0.6);
  await expect(key(page, 'way-family')).toHaveAttribute('aria-pressed', 'true');
  expect(await colors(page)).not.toBe(followed); // and it keeps following
  await page.keyboard.press('Escape');
  await expect(page.locator('.ideas')).toBeVisible();
  // A slider for the whole page takes the hand-set color along instead of going around it.
  const before = (await bg())[0];
  await slide(page, 'hue', 0.35);
  expect((await bg())[0]).not.toBe(before);
});

test('1 or 2 is there for those who want it, and one step to undo', async ({ page }) => {
  const own = await colors(page);
  await key(page, 'more').click();
  await key(page, 'compare').click();
  for (let i = 0; i < 3; i++) { await key(page, 'c2').click(); await key(page, 'better').click(); }
  await key(page, 'cancel').click();
  expect(await colors(page)).toBe(own);
  await key(page, 'compare').click();
  await key(page, 'c2').click();
  const chosen = await colors(page);
  await key(page, 'take').click();
  expect(await colors(page)).toBe(chosen);
  await page.keyboard.press('Control+z');
  expect(await colors(page)).toBe(own);
});

test('everything fits, large enough to touch, and has no color of its own', async ({ page, isMobile }) => {
  await key(page, 'more').click();
  await key(page, 'lang').click();
  await expect(tool(page)).toHaveAttribute('aria-label', 'Color tool');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  const size = page.viewportSize()!;
  const box = (await tool(page).boundingBox())!;
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(size.width);
  if (isMobile) expect(box.height).toBeLessThanOrEqual(size.height * 0.53);
  for (const b of await tool(page).locator('button:not(.idea):not(.text)').all()) {
    const r = (await b.boundingBox())!;
    expect(r.height).toBeGreaterThanOrEqual(isMobile ? 44 : 36);
  }
  const found = await tool(page).locator('header, .body, footer, button, h2, b, small, p').evaluateAll((els) =>
    els.flatMap((el) => { const s = getComputedStyle(el); return [s.color, s.backgroundColor, s.borderTopColor]; }));
  for (const c of new Set(found)) {
    const [r, g, b] = c.match(/[\d.]+/g)!.map(Number);
    expect(r === g && g === b, c).toBe(true);
  }
});

test('typing in a field of the page is left alone, and so is a slider key', async ({ page, isMobile }) => {
  test.skip(isMobile);
  await page.evaluate(() => {
    const i = document.createElement('input');
    i.id = 'field';
    document.querySelector('#stage > div')!.prepend(i);
    i.focus();
  });
  const before = await colors(page);
  await page.keyboard.type('1 2 z');
  await page.keyboard.press('Control+z');
  expect(await colors(page)).toBe(before);
  await key(page, 'hue').focus();
  await page.keyboard.press('ArrowLeft');
  await expect.poll(() => colors(page)).not.toBe(before);
  await expect(key(page, 'hue')).toBeFocused();
});

test('the panel can be moved, and never leaves the window', async ({ page, isMobile }) => {
  test.skip(isMobile);
  const h = (await tool(page).locator('header strong').boundingBox())!;
  await page.mouse.move(h.x + 12, h.y + 6);
  await page.mouse.down();
  await page.mouse.move(5000, 300, { steps: 4 });
  await page.mouse.up();
  const r = (await tool(page).boundingBox())!;
  const size = page.viewportSize()!;
  expect(r.x).toBeGreaterThan(size.width / 2);
  expect(r.x + r.width).toBeLessThanOrEqual(size.width);
  expect(r.y + r.height).toBeLessThanOrEqual(size.height);
});

test('saving shows the colors, ready to copy', async ({ page }) => {
  await expect(key(page, 'save')).toBeDisabled(); // the original needs no saving
  await key(page, 'idea-0').click();
  await key(page, 'save').click();
  await expect(page.locator('.saved .line')).toContainText('--accent: oklch(');
  await key(page, 'go-on').click();
  await expect(page.locator('.ideas')).toBeVisible();
});
