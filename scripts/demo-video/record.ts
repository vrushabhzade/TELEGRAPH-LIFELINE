/**
 * Records the two-phone demo: a sender and a receiver page side by side, driven
 * on a fixed timeline that matches the voice-over. The receiver's fake microphone
 * plays the same alert rendered by the production encoder.
 *
 *   npx tsx scripts/demo-video/record.ts   (needs `vite preview` on 127.0.0.1:4173)
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium, devices, type Page } from '@playwright/test';
import { packHeaderBody } from '../../src/core/frame.ts';
import { EXAMPLES, SPEEDS } from '../../src/core/generated/protocol.ts';
import { renderTransmission } from '../../src/core/modem/encoder.ts';
import { applyChannel } from '../../src/sim/channel.ts';
import { noiseLevelForSnr } from '../../src/sim/simulate.ts';
import { encodeWav } from '../../src/sim/wav.ts';

const BASE = 'http://127.0.0.1:4173';
const OUT = resolve('test-results/demo');
const PHONE = { width: 390, height: 844 };
const END_SEC = 140;
/** Silence before the first copy in the fake-mic file, so the receiver decodes just after the sender's first copy. */
const MIC_PAD_SEC = 3;

mkdirSync(OUT, { recursive: true });

// Fake-mic recording: example 1 (Need medical help, 3 people, Shelter A), 3 copies, +30 dB.
const fs = 48000;
const tx = renderTransmission(packHeaderBody(EXAMPLES[0]!.fields), { sampleRate: fs, symbolMs: SPEEDS.slow.symbolMs });
const ranges = tx.copyStarts.map((s, i) => [s, s + tx.copyLengths[i]!] as const);
const ch = applyChannel(tx.samples, { sampleRate: fs, noiseLevel: noiseLevelForSnr(30), distortion: 0, seed: 7, padSec: MIC_PAD_SEC, activeRanges: ranges });
const micWav = resolve(OUT, 'mic.wav');
writeFileSync(micWav, encodeWav(ch.samples, fs));
// Clean tones for the soundtrack, so viewers hear what the sender plays.
writeFileSync(resolve(OUT, 'tones.wav'), encodeWav(tx.samples, fs));

const browser = await chromium.launch({
  args: [
    '--use-fake-device-for-media-stream',
    '--use-fake-ui-for-media-stream',
    `--use-file-for-fake-audio-capture=${micWav}`,
    '--autoplay-policy=no-user-gesture-required',
  ],
});

const phone = { ...devices['Pixel 7'], viewport: PHONE, screen: PHONE, recordVideo: { dir: OUT, size: PHONE } };
const senderCtx = await browser.newContext({ ...phone, permissions: ['geolocation', 'microphone'], geolocation: { latitude: 12.3456, longitude: -45.6789 } });
const receiverCtx = await browser.newContext({ ...phone, permissions: ['microphone'] });

const sender = await senderCtx.newPage();
const senderBorn = performance.now();
const receiver = await receiverCtx.newPage();
const receiverBorn = performance.now();
const t0 = performance.now();

const log: string[] = [];
function now(): number {
  return (performance.now() - t0) / 1000;
}
async function at(sec: number, what: string, fn: () => Promise<unknown>): Promise<void> {
  const wait = sec * 1000 - (performance.now() - t0);
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  await fn();
  log.push(`${sec.toFixed(1)}s planned, ${now().toFixed(2)}s done: ${what}`);
}
const tab = (p: Page, name: string) => p.getByRole('tab', { name, exact: true }).click();

let sendClickedAt = 0;

await at(0.2, 'load both', () => Promise.all([sender.goto(BASE), receiver.goto(BASE)]));
await at(9, 'wait for Ready offline', () =>
  Promise.all([sender.locator('.offline-badge').waitFor({ timeout: 20000 }), receiver.locator('.offline-badge').waitFor({ timeout: 20000 })]),
);
await at(13, 'go offline and reload', async () => {
  await Promise.all([senderCtx.setOffline(true), receiverCtx.setOffline(true)]);
  await Promise.all([sender.reload(), receiver.reload()]);
  await Promise.all([sender.locator('.offline-badge').waitFor(), receiver.locator('.offline-badge').waitFor()]);
});
await at(26, 'choose Need medical help', () => sender.getByRole('button', { name: /Need medical help/ }).click());
await at(38, 'choose Place', () => sender.getByRole('radio', { name: 'Place' }).check());
await at(40, 'type place search', () => sender.locator('#place-search').pressSequentially('Shel', { delay: 220 }));
await at(43, 'pick Shelter A', () => sender.getByRole('option', { name: 'Shelter A' }).click());
await at(48.5, 'headcount chip 3', () => sender.locator('.chips').getByRole('button', { name: '3', exact: true }).click());
await at(49.6, 'sender: show preview card', () => sender.locator('#message-preview').evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'smooth' })));
await at(53.8, 'receiver: Listen tab', () => tab(receiver, 'Listen'));
await at(55.5, 'receiver: start listening', () => receiver.locator('#listen-toggle').click());
await at(57.5, 'sender: Send', async () => {
  await sender.locator('#send').click();
  sendClickedAt = now();
});
await at(58, 'wait for alert on receiver', () => receiver.locator('.alerts .alert').first().waitFor({ timeout: 15000 }));
await at(67.5, 'wait for Sent on sender', () => sender.getByText('Sent 3 copies').waitFor({ timeout: 15000 }));
await at(70, 'receiver: stop listening', () => receiver.locator('#listen-toggle').click());
await at(88.5, 'sender: Done', () => sender.locator('#done').click());
await at(92.8, 'sender: Safe', () => sender.getByRole('button', { name: /Safe/ }).click());
await at(94.5, 'sender: Coordinates', () => sender.getByRole('radio', { name: 'Coordinates' }).check());
await at(96.5, 'sender: Use my GPS', () => sender.locator('#use-gps').click());
await at(98, 'wait for rounded preview', () => sender.locator('#coord-preview').getByText('12.35, -45.68').waitFor({ timeout: 10000 }));
await at(104, 'sender: About tab', () => tab(sender, 'About'));
await at(129.5, 'sender: Send tab', () => tab(sender, 'Send'));
await at(END_SEC + 0.5, 'end', async () => {});

const copies = await receiver.locator('.alerts .alert').first().innerText();
const senderVideo = await sender.video()!.path();
const receiverVideo = await receiver.video()!.path();
await senderCtx.close();
await receiverCtx.close();
await browser.close();

const timing = {
  // Seconds of video recorded before t0, to trim from the start of each file.
  senderLead: (t0 - senderBorn) / 1000,
  receiverLead: (t0 - receiverBorn) / 1000,
  sendClickedAt,
  senderVideo,
  receiverVideo,
  receiverAlertText: copies,
  log,
};
writeFileSync(resolve(OUT, 'timing.json'), JSON.stringify(timing, null, 2));
console.log(JSON.stringify(timing, null, 2));