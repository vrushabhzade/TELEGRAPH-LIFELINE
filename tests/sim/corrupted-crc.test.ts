import { describe, expect, it } from 'vitest';
import { fromHex } from '../../src/core/bits.ts';
import { EXAMPLES, SPEED_IDS } from '../../src/core/generated/protocol.ts';
import { noiseLevelForSnr, simulateChannel } from '../../src/sim/simulate.ts';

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
