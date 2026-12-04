import { describe, expect, it } from 'vitest';
import { EXAMPLES, SPEED_IDS } from '../../src/core/generated/protocol.ts';
import { StreamDecoder } from '../../src/core/modem/decoder.ts';
import { noiseOnly } from '../../src/sim/channel.ts';
import { noiseLevelForSnr, simulateChannel } from '../../src/sim/simulate.ts';

const header = EXAMPLES[0]!.fields;

describe('signal metrics', () => {
  it('reports "no signal" (null tone SNR) for noise alone', () => {
    const fs = 48000;
    for (const speed of SPEED_IDS) {
      const d = new StreamDecoder({ sampleRate: fs, speed });
      const samples = noiseOnly(5, fs, 0.05, 99);
      let nonNull = 0;
      for (let i = 0; i < samples.length; i += 2048) {
        d.push(samples.subarray(i, i + 2048));
        if (i > fs && d.metrics().toneSnrDb !== null) nonNull++;
      }
      expect(nonNull, speed).toBe(0);
    }
  });

  it('reports a high tone SNR while a clean frame is playing', () => {
    const r = simulateChannel({ header, noiseLevel: noiseLevelForSnr(10), distortion: 0 });
    const ev = r.events.find((e) => e.speed === 'slow' && e.result.ok);
    expect(ev?.toneSnrDb).not.toBeNull();
    // +10 dB wideband plus about 27.8 dB processing gain at Slow.
    expect(ev!.toneSnrDb!).toBeGreaterThan(25);
  });
});
