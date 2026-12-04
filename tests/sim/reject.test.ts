import { describe, expect, it } from 'vitest';
import { fromHex } from '../../src/core/bits.ts';
import { EXAMPLES, SPEED_IDS } from '../../src/core/generated/protocol.ts';
import { StreamDecoder } from '../../src/core/modem/decoder.ts';
import { noiseOnly } from '../../src/sim/channel.ts';
import { decodeSamples, noiseLevelForSnr, simulateChannel } from '../../src/sim/simulate.ts';

const header = EXAMPLES[0]!.fields;

describe('corrupted CRC (audio level)', () => {
  for (const speed of SPEED_IDS) {
    it(`${speed}: a frame with a wrong CRC yields no alert and one CRC rejection`, () => {
      const bad = fromHex(EXAMPLES[0]!.bodyHex);
      bad[9]! ^= 0x01;
      const r = simulateChannel({ header, noiseLevel: noiseLevelForSnr(20), distortion: 0, speed, bodyOverride: bad });
      expect(r.success).toBe(false);
      expect(r.crcValid).toBe(false);
      expect(r.decoded).toBeNull();
      expect(r.validFrames).toBe(0);
      expect(r.rejected.crc).toBe(1);
      expect(r.events.every((e) => !e.result.ok)).toBe(true);
    });

    it(`${speed}: a corrupted header byte is rejected`, () => {
      const bad = fromHex(EXAMPLES[0]!.bodyHex);
      bad[1]! ^= 0x10; // headcount 3 -> 19, CRC unchanged
      const r = simulateChannel({ header, noiseLevel: noiseLevelForSnr(20), distortion: 0, speed, bodyOverride: bad });
      expect(r.decoded).toBeNull();
      expect(r.rejected.crc).toBe(1);
    });
  }

  it('a valid CRC with a reserved alert type is rejected with reason "field"', () => {
    const r = simulateChannel({ header: { ...header, alertType: 7 }, noiseLevel: noiseLevelForSnr(20), distortion: 0 });
    expect(r.decoded).toBeNull();
    expect(r.rejected.field).toBe(1);
  });
});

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
