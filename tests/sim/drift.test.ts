import { describe, expect, it } from 'vitest';
import { EXAMPLES, SPEED_IDS } from '../../src/core/generated/protocol.ts';
import { noiseLevelForSnr, simulateChannel } from '../../src/sim/simulate.ts';

const SEEDS = 10;
const header = EXAMPLES[0]!.fields;
const noiseLevel = noiseLevelForSnr(10);

describe('timing drift (sample clock offset), +10 dB', () => {
  for (const speed of SPEED_IDS) {
    for (const ppm of [-5000, -1000, 1000, 5000]) {
      it(`${speed} decodes at ${ppm / 10000}% offset`, () => {
        for (let seed = 1; seed <= SEEDS; seed++) {
          const r = simulateChannel({ header, noiseLevel, distortion: 0, speed, seed, driftPpm: ppm });
          expect(r.success, `seed ${seed}`).toBe(true);
        }
      });
    }
  }

  for (const ppm of [-10000, 10000]) {
    it(`slow decodes at ${ppm / 10000}% offset`, () => {
      for (let seed = 1; seed <= SEEDS; seed++) {
        const r = simulateChannel({ header, noiseLevel, distortion: 0, speed: 'slow', seed, driftPpm: ppm });
        expect(r.success, `seed ${seed}`).toBe(true);
      }
    });

    it(`negative control: slow at ${ppm / 10000}% fails with tracking disabled`, () => {
      for (let seed = 1; seed <= SEEDS; seed++) {
        const r = simulateChannel({ header, noiseLevel, distortion: 0, speed: 'slow', seed, driftPpm: ppm, tracking: false });
        expect(r.success, `seed ${seed}`).toBe(false);
        // Failing must mean "no alert", never a wrong alert.
        expect(r.decodedHeader).toBeNull();
      }
    });
  }
});
