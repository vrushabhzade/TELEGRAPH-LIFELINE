import { afterAll, describe, expect, it } from 'vitest';
import { EXAMPLES, SPEED_IDS } from '../../src/core/generated/protocol.ts';
import { noiseLevelForSnr, simulateChannel } from '../../src/sim/simulate.ts';

const SEEDS = 20;
const REQUIRED_SNRS = [20, 10, 0, -10];
const REPORT_SNRS = [-15, -20];

describe('round trip through the simulated channel', () => {
  for (const ex of EXAMPLES) {
    for (const speed of SPEED_IDS) {
      for (const snr of REQUIRED_SNRS) {
        it(`${speed}, ${snr} dB, ${SEEDS} seeds: "${ex.name}"`, () => {
          for (let seed = 1; seed <= SEEDS; seed++) {
            const r = simulateChannel({ header: ex.fields, noiseLevel: noiseLevelForSnr(snr), distortion: 0, speed, seed });
            expect(r.success, `seed ${seed}`).toBe(true);
            expect(r.decodedHeader).toEqual(ex.fields);
          }
        });
      }
    }
  }

  it('decodes at 44.1 kHz (fractional samples per symbol), 0 dB, both speeds', () => {
    for (const speed of SPEED_IDS) {
      for (let seed = 1; seed <= SEEDS; seed++) {
        const r = simulateChannel({
          header: EXAMPLES[0]!.fields,
          noiseLevel: noiseLevelForSnr(0),
          distortion: 0,
          speed,
          seed,
          sampleRate: 44100,
        });
        expect(r.success, `${speed} seed ${seed}`).toBe(true);
      }
    }
  });

  for (const distortion of [0.5, 1]) {
    it(`survives distortion ${distortion} at +10 dB`, () => {
      for (const speed of SPEED_IDS) {
        for (let seed = 1; seed <= SEEDS; seed++) {
          const r = simulateChannel({ header: EXAMPLES[0]!.fields, noiseLevel: noiseLevelForSnr(10), distortion, speed, seed });
          expect(r.success, `${speed} seed ${seed}`).toBe(true);
        }
      }
    });
  }

  it('is deterministic for a given seed', () => {
    const run = () =>
      simulateChannel({ header: EXAMPLES[1]!.fields, noiseLevel: noiseLevelForSnr(-18), distortion: 0.3, seed: 7 });
    const a = run();
    const b = run();
    expect({ ...a, events: a.events.length }).toEqual({ ...b, events: b.events.length });
  });
});

describe('low-SNR report (informational, not asserted)', () => {
  const rows: string[] = [];
  afterAll(() => {
    console.log(['', 'Low-SNR report (white noise, 20 seeds):', ...rows].join('\n'));
  });

  for (const speed of SPEED_IDS) {
    for (const snr of REPORT_SNRS) {
      it(`${speed} at ${snr} dB`, () => {
        let ok = 0;
        let ber = 0;
        for (let seed = 1; seed <= SEEDS; seed++) {
          const r = simulateChannel({ header: EXAMPLES[0]!.fields, noiseLevel: noiseLevelForSnr(snr), distortion: 0, speed, seed });
          if (r.success) ok++;
          ber += r.bitErrorRate;
          // Whatever happens, a decoded frame must never be wrong.
          if (r.decodedHeader) expect(r.decodedHeader).toEqual(EXAMPLES[0]!.fields);
        }
        rows.push(`  ${speed.padEnd(6)} ${String(snr).padStart(4)} dB  success ${String(ok).padStart(2)}/${SEEDS}  mean BER ${(ber / SEEDS).toExponential(2)}`);
      });
    }
  }
});
