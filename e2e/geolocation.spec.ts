import { expect, test, type Page } from '@playwright/test';

const BASE = 'http://127.0.0.1:4173';
const DENIED = 'Location permission is off. Allow it in browser settings or type the coordinates.';

/** Collect every request that leaves the app's origin (Req 14.2). */
function trackForeign(page: Page): string[] {
  const foreign: string[] = [];
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (u.origin !== BASE && u.protocol !== 'data:' && u.protocol !== 'blob:') foreign.push(r.url());
  });
  return foreign;
}

const geoCalls = (page: Page) => page.evaluate(() => (window as unknown as { __geoCalls: number }).__geoCalls);

test('"Use my GPS" fills the coordinates without sending, and never asks on load', async ({ page, context }) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 12.3456, longitude: -45.6789 });
  // Count position requests, passing through to the real (emulated) geolocation (Req 8.4).
  await page.addInitScript(() => {
    const w = window as unknown as { __geoCalls: number };
    w.__geoCalls = 0;
    const original = Geolocation.prototype.getCurrentPosition;
    Geolocation.prototype.getCurrentPosition = function (this: Geolocation, ...args) {
      w.__geoCalls++;
      return original.apply(this, args);
    };
  });
  const foreign = trackForeign(page);

  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Telegraph Lifeline' })).toBeVisible();

  // Select an alert type so "#send is enabled" depends only on the coordinates.
  await page.locator('#view-send .preset[data-type="4"]').click();
  await page.getByRole('radio', { name: 'Coordinates' }).check();
  const gps = page.locator('#use-gps');
  await expect(gps).toBeVisible();
  await expect(gps).toHaveText('Use my GPS');
  expect(await geoCalls(page)).toBe(0);

  await gps.click();
  await expect(page.locator('#lat')).toHaveValue('12.3456');
  await expect(page.locator('#lon')).toHaveValue('-45.6789');
  await expect(page.locator('#coord-preview')).toContainText('12.35, -45.68');
  await expect(gps).toBeEnabled();
  await expect(gps).toHaveText('Use my GPS');
  expect(await geoCalls(page)).toBe(1);

  // Filling the fields leaves the Transmit_State alone; sending needs its own click (Req 8.7).
  await expect(page.locator('.tx-status')).not.toContainText('Sending');
  await expect(page.locator('#send')).toBeEnabled();
  await expect(page.locator('#gps-error')).toHaveText('');

  expect(foreign).toEqual([]);
});

test('a denied position request keeps typed values and announces the error', async ({ page }) => {
  // Stub the browser API: every request fails with PERMISSION_DENIED (code 1).
  await page.addInitScript(() => {
    const w = window as unknown as { __geoCalls: number };
    w.__geoCalls = 0;
    Geolocation.prototype.getCurrentPosition = function (_success: PositionCallback, error?: PositionErrorCallback | null) {
      w.__geoCalls++;
      setTimeout(() => {
        error?.({
          code: 1,
          message: 'User denied Geolocation',
          PERMISSION_DENIED: 1,
          POSITION_UNAVAILABLE: 2,
          TIMEOUT: 3,
        } as GeolocationPositionError);
      }, 50);
    };
  });
  const foreign = trackForeign(page);

  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Telegraph Lifeline' })).toBeVisible();

  await page.locator('#view-send .preset[data-type="4"]').click();
  await page.getByRole('radio', { name: 'Coordinates' }).check();
  await page.locator('#lat').fill('1.5');
  await page.locator('#lon').fill('2.5');
  expect(await geoCalls(page)).toBe(0);

  await page.locator('#use-gps').click();
  await expect(page.getByRole('alert').filter({ hasText: DENIED })).toHaveCount(1);
  await expect(page.locator('#gps-error')).toHaveText(DENIED);
  await expect(page.locator('#gps-error')).toHaveAttribute('role', 'alert');
  expect(await geoCalls(page)).toBe(1);

  // The failure keeps what the user typed (Req 8.11).
  await expect(page.locator('#lat')).toHaveValue('1.5');
  await expect(page.locator('#lon')).toHaveValue('2.5');
  await expect(page.locator('#use-gps')).toBeEnabled();
  await expect(page.locator('.tx-status')).not.toContainText('Sending');

  expect(foreign).toEqual([]);
});
