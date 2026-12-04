// One-off: capture UI screenshots into test-results/ (run with `npx tsx e2e/screenshots.ts` while `vite preview` runs on 4173).
import { resolve } from 'node:path';
import { chromium, devices } from '@playwright/test';
import { makeWav } from '../scripts/make-wav.ts';

const wav = resolve('test-results/shot-alert.wav');
makeWav(wav, 20, 'slow');
const browser = await chromium.launch({
  args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-audio-capture=${wav}`],
});
const context = await browser.newContext({ ...devices['Pixel 7'], permissions: ['microphone'] });
const page = await context.newPage();
await page.goto('http://127.0.0.1:4173');
await page.getByRole('button', { name: /Need medical help/ }).click();
await page.getByRole('radio', { name: 'Place' }).check();
await page.locator('#place-search').fill('Shelter');
await page.getByRole('option', { name: 'Shelter A' }).click(); // commits place index 2
for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'More people' }).click();
await page.screenshot({ path: 'test-results/send.png', fullPage: true });
await page.getByRole('tab', { name: 'Listen' }).click();
await page.locator('#listen-toggle').click();
await page.locator('.alerts .alert').first().waitFor({ timeout: 45_000 });
await page.waitForTimeout(600);
await page.screenshot({ path: 'test-results/listen.png', fullPage: true });
await browser.close();
console.log('screenshots written');
