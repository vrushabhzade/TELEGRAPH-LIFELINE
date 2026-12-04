import { expect, test, type Page } from '@playwright/test';

const BASE = 'http://127.0.0.1:4173';

/** The record the unchanged MessageIdAllocator writes under `tl.sent.v1` (src/core/msgid.ts). */
interface SentRecord {
  ids: number[];
  keys: { key: string; at: number }[];
}

async function readSent(page: Page): Promise<SentRecord> {
  const record = await page.evaluate(() => JSON.parse(localStorage.getItem('tl.sent.v1') ?? 'null') as unknown);
  expect(record).not.toBeNull();
  return record as SentRecord;
}

/**
 * Click Send, wait for the fresh "Sending copy 1 of 3" (the view resets `.tx-status`
 * to "Starting…" on each click), cancel, and wait until radio.send has settled:
 * "Cancelled." shows only after the 300 ms half-duplex tail, and by then
 * recordSentKey has run.
 */
async function sendAndCancel(page: Page): Promise<void> {
  const send = page.locator('#send');
  const message = page.locator('#view-send .message');
  await send.click();
  await expect(message).not.toHaveText('Cancelled.');
  await expect(page.locator('.tx-status')).toBeVisible();
  await expect(page.locator('.tx-status')).toHaveText('Sending copy 1 of 3');
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(message).toHaveText('Cancelled.');
  await expect(send).toBeEnabled();
}

test('Send again and a speed change reuse the Message_ID; an edit allocates exactly one new one', async ({ page }) => {
  const foreign: string[] = [];
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (u.origin !== BASE && u.protocol !== 'data:' && u.protocol !== 'blob:') foreign.push(r.url());
  });

  // Fresh context: empty storage, default speed Standard.
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Telegraph Lifeline' })).toBeVisible();
  const send = page.locator('#send');

  // First send allocates one Message_ID and records one transmission.
  await page.getByRole('button', { name: /Safe/ }).click();
  await expect(send).toHaveText('Send alert · ~9 s');
  await sendAndCancel(page);
  let sent = await readSent(page);
  expect(sent.ids).toHaveLength(1);
  expect(sent.keys).toHaveLength(1);
  await expect(send).toHaveText('Send again · ~9 s');

  // A speed change keeps the Pending_Alert; "Send again" reuses its Message_ID (Req 11.18, 11.19).
  await page.getByRole('radio', { name: /Extra reliable/ }).check();
  await expect(send).toHaveText('Send again · ~18 s');
  await sendAndCancel(page);
  sent = await readSent(page);
  const firstId = sent.ids[0];
  expect(sent.ids).toHaveLength(1);
  expect(sent.keys).toHaveLength(2);
  expect(sent.keys[0]?.key).toBe(sent.keys[1]?.key);
  expect(sent.keys[0]?.key.startsWith(`${firstId}:`)).toBe(true);
  expect(sent.keys[1]?.key.startsWith(`${firstId}:`)).toBe(true);

  // An alert-type edit discards the Pending_Alert; the next Send allocates exactly one new id (Req 11.20, 11.22).
  await page.getByRole('button', { name: /Trapped/ }).click();
  await expect(send).toHaveText('Send alert · ~18 s');
  await sendAndCancel(page);
  sent = await readSent(page);
  expect(sent.ids).toHaveLength(2);
  expect(sent.ids[1]).not.toBe(sent.ids[0]);
  expect(sent.keys).toHaveLength(3);
  expect(sent.keys[2]?.key.startsWith(`${sent.ids[1]}:`)).toBe(true);

  expect(foreign).toEqual([]);
});
