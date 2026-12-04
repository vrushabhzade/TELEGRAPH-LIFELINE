import { describe, expect, it } from 'vitest';
import { EXAMPLES, SPEED_IDS } from '../../src/core/generated/protocol.ts';
import { noiseOnly } from '../../src/sim/channel.ts';
import { decodeSamples, noiseLevelForSnr, simulateChannel } from '../../src/sim/simulate.ts';

const header = EXAMPLES[0]!.fields;

describe('false accepts', () => {
  it('60 s of noise alone produces no alerts on either decoder', () => {
    const fs = 48000;
    const samples = noiseOnly(60, fs, 0.05, 4242);
    const { events, decoders } = decodeSamples(samples, fs);
    expect(events.filter((e) => e.result.ok)).toHaveLength(0);
    for (const d of decoders) expect(d.metrics().valid).toBe(0);
  });

  it('a frame buried at -30 dB never yields a wrong alert', () => {
    for (const speed of SPEED_IDS) {
      for (let seed = 1; seed <= 20; seed++) {
        const r = simulateChannel({ header, noiseLevel: noiseLevelForSnr(-30), distortion: 0, speed, seed });
        for (const e of r.events) {
          if (e.result.ok) expect(e.result.header).toEqual(header);
        }
      }
    }
  });
});
