import { spawn, type ChildProcess } from 'node:child_process';
import { cp, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';

// The built tool as a person starts it: double-click, a page opens, one click per project.
const root = fileURLToPath(new URL('../', import.meta.url));
let work: string;
let tool: ChildProcess;
let address: string;
test.beforeEach(async () => {
  work = await mkdtemp(join(tmpdir(), 'second coat home-'));
  await cp(join(root, 'fixtures/plain-css'), join(work, 'my shop'), { recursive: true });
  tool = spawn('node', [join(root, 'dist/secondcoat.mjs'), 'home', '--no-open', '--port', '4310'], { env: { ...process.env, SECONDCOAT_HOME: join(work, 'home') } });
  address = await new Promise((ok) => tool.stdout!.on('data', (d: Buffer) => { const m = /http:\S+/.exec(String(d)); if (m) ok(m[0]); }));
});
test.afterEach(async () => { tool.kill(); await rm(work, { recursive: true, force: true }); });

test('add a project, open it, color it, save, come back', async ({ page, context }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(address);
  await expect(page.locator('h1')).toHaveText('Which project?');
  await page.locator('#path').fill(join(work, 'nothing here'));
  await page.locator('#add').click();
  await expect(page.locator('#say')).toHaveText('There is no folder at that path.');
  await page.locator('#path').fill(`"${join(work, 'my shop')}"`); // "Copy as path" on Windows adds the quotes
  await page.locator('#path').press('Enter');
  await expect(page.locator('#projects b')).toHaveText('my shop');
  const [site] = await Promise.all([context.waitForEvent('page'), page.locator('#projects .main').click()]);
  await expect(site.locator('.ideas')).toBeVisible();
  await site.locator('[data-key="idea-0"]').click();
  await site.locator('[data-key=save]').click();
  await expect(site.locator('.saved')).toBeVisible();
  expect(await readFile(join(work, 'my shop/.secondcoat/tokens.css'), 'utf8')).toContain('{');
  await page.bringToFront();
  await expect(page.locator('#projects')).toContainText('Colors saved in .secondcoat');
  await expect(page.locator('#projects .main')).toHaveText('Open again');
  await page.locator('#lang').click();
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.locator('h1')).toHaveText('أي مشروع؟');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  await page.locator('#quit').click();
  await expect(page.locator('h1')).toHaveText('توقفت الأداة. يمكنك إغلاق هذه الصفحة.');
  await expect.poll(() => tool.exitCode).toBe(0);
  expect(errors).toEqual([]);
});
