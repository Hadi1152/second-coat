import { defineConfig, devices } from '@playwright/test';
// CHROMIUM_PATH lets a machine use a browser it already has.
const executablePath = process.env.CHROMIUM_PATH;
export default defineConfig({
  testDir: 'e2e',
  use: { screenshot: 'only-on-failure', launchOptions: executablePath ? { executablePath } : {} },
  projects: [
    { name: 'desktop', use: { screenshot: 'only-on-failure', ...devices['Desktop Chrome'] } },
    { name: 'phone', use: { screenshot: 'only-on-failure', ...devices['Pixel 7'] } },
  ],
});
