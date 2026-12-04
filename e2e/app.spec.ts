import { resolve } from 'node:path';
import { chromium, expect, test } from '@playwright/test';
import { makeWav } from '../scripts/make-wav.ts';

const BASE = 'http://localhost:4173';

test('works offline after the first load and never contacts another origin', async ({ page, context }) => {
  const foreign: string[] = [];
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (u.origin !== BASE && u.protocol !== 'data:' && u.protocol !== 'blob:') foreign.push(r.url());
  });

  await page.goto('/');
  await expect(page.locator('.offline-badge')).toBeVisible({ timeout: 30_000 });
  await page.evaluate(() => navigator.serviceWorker.ready);

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Telegraph Lifeline' })).toBeVisible();

  // Compose an alert while offline.
  const send = page.locator('#send');
  await expect(send).toBeDisabled();
  await page.getByRole('button', { name: /Need medical help/ }).click();
  await page.getByRole('radio', { name: 'Coordinates' }).check();
  await page.locator('#lat').fill('12.3456');
  await page.locator('#lon').fill('-45.6789');
  await expect(page.locator('#coord-preview')).toContainText('12.35, -45.68');
  await expect(send).toBeEnabled();
  await page.locator('#lat').fill('95');
  await expect(page.locator('#lat-error')).toContainText('between -90 and 90');
  await expect(send).toBeDisabled();

  // Listen and About screens render offline.
  await page.getByRole('tab', { name: 'Listen' }).click();
  await expect(page.locator('#listen-toggle')).toBeVisible();
  await page.getByRole('tab', { name: 'About' }).click();
  await expect(page.locator('#offline-status')).toContainText('Ready offline');

  expect(foreign).toEqual([]);
});

test('decodes an alert from a fake microphone', async () => {
  const wav = resolve('test-results/e2e-alert.wav');
  makeWav(wav, 20, 'slow');
  const browser = await chromium.launch({
    args: [
      '--use-fake-device-for-media-stream',
      '--use-fake-ui-for-media-stream',
      `--use-file-for-fake-audio-capture=${wav}`,
      '--autoplay-policy=no-user-gesture-required',
    ],
  });
  try {
    const context = await browser.newContext({ permissions: ['microphone'] });
    const page = await context.newPage();
    await page.goto(BASE);
    await page.getByRole('tab', { name: 'Listen' }).click();
    await page.locator('#listen-toggle').click();
    await expect(page.locator('#listen-toggle')).toHaveText('Stop listening');

    const alert = page.locator('.alerts .alert').first();
    await expect(alert).toBeVisible({ timeout: 45_000 });
    await expect(alert).toContainText('Need medical help');
    await expect(alert).toContainText('3 people');
    await expect(alert).toContainText('Shelter A');
    await expect(alert).toContainText('CRC OK');
    // Three copies dedup into a single entry.
    await expect(page.locator('.alerts .alert')).toHaveCount(1);
  } finally {
    await browser.close();
  }
});
