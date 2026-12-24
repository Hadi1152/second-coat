import { expect, test } from '@playwright/test';

const page_ = new URL('../dist/starting-points.html', import.meta.url).href;

test.beforeEach(async ({ page }) => {
  await page.route('**/fonts.googleapis.com/**', (r) => r.fulfill({ contentType: 'text/css', body: '' }));
});

test('review all 24, then read the result', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(page_);
  const ground = (): Promise<string> =>
    page.locator('#stage .site').evaluate((el) => getComputedStyle(el).backgroundColor);

  await expect(page.locator('#count')).toHaveText('1 / 24');
  const before = await ground();
  await page.click('#next');
  expect(await ground()).not.toBe(before);
  await page.click('#prev');

  for (let i = 0; i < 24; i++) await page.click(i % 3 === 0 ? '#drop' : '#keep');
  await expect(page.locator('#many')).toBeVisible();
  await expect(page.locator('.cell.out')).toHaveCount(8);

  // Clipboard refused, as in some embedded viewers: the text appears instead.
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: () => Promise.reject() } });
  });
  await page.fill('#note', 'test note');
  await page.click('#copy');
  const result = await page.locator('#result').inputValue();
  expect(result).toContain('L1, L4, L7, L10, D1, D4, D7, D10');
  expect(result).toContain('test note');

  await page.reload(); // answers survive
  await expect(page.locator('.cell.out')).toHaveCount(8);
  expect(errors).toEqual([]);
});

test('nothing overflows sideways', async ({ page }) => {
  await page.goto(page_);
  const over = (): Promise<number> =>
    page.evaluate(() => Math.max(
      document.documentElement.scrollWidth - innerWidth,
      document.getElementById('stage')!.scrollWidth - document.getElementById('stage')!.clientWidth,
    ));
  expect(await over()).toBeLessThanOrEqual(0);
  await page.click('#all');
  expect(await over()).toBeLessThanOrEqual(0);
});

test('controls carry no color of their own', async ({ page }) => {
  await page.goto(page_);
  const colors = await page.locator('#bar, #bar *').evaluateAll((els) =>
    els.flatMap((el) => {
      const s = getComputedStyle(el);
      return [s.color, s.backgroundColor, s.borderTopColor];
    }));
  for (const c of colors) {
    const [r, g, b] = c.match(/[\d.]+/g)!.map(Number);
    expect(r === g && g === b, c).toBe(true);
  }
});
