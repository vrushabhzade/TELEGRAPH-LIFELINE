/**
 * Write a WAV of a full 3-copy transmission through the simulated channel.
 *
 *   npx tsx scripts/make-wav.ts [out.wav] [snrDb] [speed]
 *
 * Default: example 1 (Need medical help, 3 people, Shelter A) at +20 dB, Slow.
 * Used by the fake-microphone E2E test, and handy for demos (play it to a phone).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { packHeaderBody } from '../src/core/frame.ts';
import { EXAMPLES, SPEEDS, type SpeedId } from '../src/core/generated/protocol.ts';
import { renderTransmission } from '../src/core/modem/encoder.ts';
import { applyChannel } from '../src/sim/channel.ts';
import { noiseLevelForSnr } from '../src/sim/simulate.ts';
import { encodeWav } from '../src/sim/wav.ts';

export function makeWav(out: string, snrDb = 20, speed: SpeedId = 'slow'): void {
  const fs = 48000;
  const body = packHeaderBody(EXAMPLES[0]!.fields);
  const tx = renderTransmission(body, { sampleRate: fs, symbolMs: SPEEDS[speed].symbolMs, amplitude: 0.5 });
  const ranges = tx.copyStarts.map((s, i) => [s, s + tx.copyLengths[i]!] as const);
  const ch = applyChannel(tx.samples, {
    sampleRate: fs,
    noiseLevel: noiseLevelForSnr(snrDb),
    distortion: 0,
    seed: 11,
    padSec: 1.5,
    activeRanges: ranges,
  });
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, encodeWav(ch.samples, fs));
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  const out = resolve(process.argv[2] ?? 'test-results/alert.wav');
  makeWav(out, Number(process.argv[3] ?? 20), (process.argv[4] as SpeedId) ?? 'slow');
  console.log(`Wrote ${out}`);
}
