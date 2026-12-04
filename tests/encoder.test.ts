import { describe, expect, it } from 'vitest';
import { frameBits, fromHex } from '../src/core/bits.ts';
import {
  EXAMPLES,
  FRAME_SYMBOLS,
  MARK_HZ,
  RAMP_MS,
  SPACE_HZ,
  SPEEDS,
  SPEED_IDS,
} from '../src/core/generated/protocol.ts';
import {
  DEFAULT_AMPLITUDE,
  encodeBits,
  encodeCopy,
  renderTransmission,
  samplesPerSymbol,
  symbolStart,
  toneFor,
  transmissionSeconds,
} from '../src/core/modem/encoder.ts';
import { goertzelPower } from '../src/core/modem/goertzel.ts';

const body = fromHex(EXAMPLES[0]!.bodyHex);
const RATES = [44100, 48000];

describe('encoder', () => {
  it('is deterministic', () => {
    const a = encodeCopy(body, { sampleRate: 48000 });
    const b = encodeCopy(body, { sampleRate: 48000 });
    expect(a).toEqual(b);
  });

  it('defaults to the Slow profile and amplitude 0.5', () => {
    const a = encodeCopy(body, { sampleRate: 48000 });
    expect(a.length).toBe(FRAME_SYMBOLS * 1200);
    expect(SPEEDS.slow.symbolMs).toBe(25);
    const peak = a.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    expect(peak).toBeLessThanOrEqual(DEFAULT_AMPLITUDE + 1e-6);
    expect(peak).toBeGreaterThan(DEFAULT_AMPLITUDE * 0.99);
  });

  it('clamps amplitude to 1.0', () => {
    const a = encodeCopy(body, { sampleRate: 48000, amplitude: 3 });
    const peak = a.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    expect(peak).toBeLessThanOrEqual(1);
  });

  for (const rate of RATES) {
    for (const id of SPEED_IDS) {
      const symbolMs = SPEEDS[id].symbolMs;
      describe(`${id} at ${rate} Hz`, () => {
        const bits = frameBits(body);
        const x = encodeBits(bits, { sampleRate: rate, symbolMs });
        const sps = samplesPerSymbol(rate, symbolMs);

        it('has the exact copy length', () => {
          expect(x.length).toBe(Math.round(FRAME_SYMBOLS * sps));
        });

        it('puts the correct tone in every symbol, at least 30 dB above the other', () => {
          for (let i = 0; i < bits.length; i++) {
            const start = symbolStart(i, sps);
            const len = symbolStart(i + 1, sps) - start;
            const want = toneFor(bits[i]!);
            const other = want === MARK_HZ ? SPACE_HZ : MARK_HZ;
            const pw = goertzelPower(x, start, len, want, rate);
            const po = goertzelPower(x, start, len, other, rate);
            expect(10 * Math.log10(pw / po), `symbol ${i}`).toBeGreaterThan(30);
          }
        });

        it('is phase-continuous (no jumps at symbol boundaries)', () => {
          // A sine of amplitude A at f changes by at most A * 2 pi f / fs per sample.
          const bound = DEFAULT_AMPLITUDE * ((2 * Math.PI * Math.max(MARK_HZ, SPACE_HZ)) / rate) * 1.02;
          let maxStep = 0;
          for (let n = 1; n < x.length; n++) maxStep = Math.max(maxStep, Math.abs(x[n]! - x[n - 1]!));
          expect(maxStep).toBeLessThanOrEqual(bound);
        });

        it('fades in and out over the ramp', () => {
          const ramp = Math.round((RAMP_MS * rate) / 1000);
          expect(Math.abs(x[0]!)).toBeLessThan(1e-6);
          expect(Math.abs(x[x.length - 1]!)).toBeLessThan(0.01);
          const head = x.slice(0, Math.floor(ramp / 4)).reduce((m, v) => Math.max(m, Math.abs(v)), 0);
          expect(head).toBeLessThan(DEFAULT_AMPLITUDE * 0.2);
        });
      });
    }
  }

  it('renders three copies with 10-symbol gaps: 8.9 s Slow, 17.8 s Slower', () => {
    expect(transmissionSeconds(SPEEDS.slow.symbolMs)).toBeCloseTo(8.9, 9);
    expect(transmissionSeconds(SPEEDS.slower.symbolMs)).toBeCloseTo(17.8, 9);
    for (const rate of RATES) {
      for (const id of SPEED_IDS) {
        const tx = renderTransmission(body, { sampleRate: rate, symbolMs: SPEEDS[id].symbolMs });
        const expected = transmissionSeconds(SPEEDS[id].symbolMs) * rate;
        expect(Math.abs(tx.samples.length - expected)).toBeLessThanOrEqual(1);
        expect(tx.copies).toBe(3);
        const sps = samplesPerSymbol(rate, SPEEDS[id].symbolMs);
        // Gap between copies is silent.
        const gapStart = tx.copyStarts[0]! + tx.copyLengths[0]!;
        const gap = tx.samples.slice(gapStart, tx.copyStarts[1]!);
        expect(gap.length).toBe(Math.round(122 * sps) - Math.round(112 * sps));
        expect(gap.every((v) => v === 0)).toBe(true);
        // Every copy is identical.
        const c0 = tx.samples.slice(tx.copyStarts[0]!, tx.copyStarts[0]! + tx.copyLengths[0]!);
        const c2 = tx.samples.slice(tx.copyStarts[2]!, tx.copyStarts[2]! + tx.copyLengths[2]!);
        expect(c2).toEqual(c0);
      }
    }
  });
});
