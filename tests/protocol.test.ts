import { describe, expect, it } from 'vitest';
import { crc } from '../src/core/crc.ts';
import { bitsToBytes, bytesToBits, frameBits, fromHex, toHex } from '../src/core/bits.ts';
import { pack, packHeaderBody, parse } from '../src/core/frame.ts';
import {
  AlertType,
  BODY_BYTES,
  CRC_PARAMS,
  EXAMPLES,
  FRAME_SYMBOLS,
  packHeader,
  unpackHeader,
} from '../src/core/generated/protocol.ts';
import {
  decodeLocation,
  describeLocation,
  encodeLocation,
  gridFromLatLon,
  gridToLatLon,
} from '../src/core/location.ts';

describe('CRC-16/CCITT-FALSE', () => {
  it('matches the check value for "123456789"', () => {
    expect(crc(new TextEncoder().encode('123456789'))).toBe(0x29b1);
    expect(CRC_PARAMS.check).toBe(0x29b1);
  });
});

describe('worked examples from protocol.md', () => {
  it('has both examples', () => {
    expect(EXAMPLES).toHaveLength(2);
  });

  for (const ex of EXAMPLES) {
    it(`packs and parses "${ex.name}"`, () => {
      const body = packHeaderBody(ex.fields);
      expect(toHex(body)).toBe(ex.bodyHex);
      const result = parse(fromHex(ex.bodyHex));
      expect(result.ok).toBe(true);
      if (result.ok) expect(result.header).toEqual(ex.fields);
    });
  }

  it('builds example 1 from an alert description', () => {
    const body = pack({
      alertType: AlertType.NEED_MEDICAL,
      headcount: 3,
      location: { kind: 'place', listId: 1, index: 2 },
      messageId: 0x5a,
      hopCount: 0,
    });
    expect(toHex(body)).toBe('0143000100025A0056C6');
  });

  it('builds example 2 from typed coordinates', () => {
    const body = pack({
      alertType: AlertType.SAFE,
      headcount: 0,
      location: gridFromLatLon(12.3456, -45.6789),
      messageId: 0xc3,
      hopCount: 1,
    });
    expect(toHex(body)).toBe('0180A7FB3478C301E343');
  });
});

describe('corrupted CRC rejection (frame level)', () => {
  for (const ex of EXAMPLES) {
    it(`rejects every single-bit flip of "${ex.name}"`, () => {
      const good = fromHex(ex.bodyHex);
      let rejected = 0;
      for (let bit = 0; bit < BODY_BYTES * 8; bit++) {
        const bad = Uint8Array.from(good);
        bad[bit >> 3]! ^= 0x80 >> (bit & 7);
        const result = parse(bad);
        expect(result.ok, `bit ${bit}`).toBe(false);
        if (!result.ok) expect(result.reason).toBe('crc');
        rejected++;
      }
      expect(rejected).toBe(80);
    });
  }

  it('rejects every two-bit flip of example 1', () => {
    const good = fromHex(EXAMPLES[0]!.bodyHex);
    for (let a = 0; a < 80; a++) {
      for (let b = a + 1; b < 80; b++) {
        const bad = Uint8Array.from(good);
        bad[a >> 3]! ^= 0x80 >> (a & 7);
        bad[b >> 3]! ^= 0x80 >> (b & 7);
        expect(parse(bad).ok).toBe(false);
      }
    }
  });

  it('rejects a body of the wrong length', () => {
    expect(parse(new Uint8Array(9)).ok).toBe(false);
  });
});

describe('field validation', () => {
  const base = EXAMPLES[0]!.fields;

  it('rejects a version other than 1 with reason "version"', () => {
    for (const version of [0, 2, 255]) {
      const r = parse(packHeaderBody({ ...base, version }));
      expect(r).toEqual({ ok: false, reason: 'version' });
    }
  });

  it('rejects reserved alert types 0, 6, 7 with reason "field"', () => {
    for (const alertType of [0, 6, 7]) {
      expect(parse(packHeaderBody({ ...base, alertType }))).toEqual({ ok: false, reason: 'field' });
    }
  });

  it('accepts alert types 1-5', () => {
    for (const alertType of [1, 2, 3, 4, 5]) expect(parse(packHeaderBody({ ...base, alertType })).ok).toBe(true);
  });

  it('rejects non-zero reserved location bits', () => {
    expect(parse(packHeaderBody({ ...base, location: 0x01010002 })).ok).toBe(false);
    expect(parse(packHeaderBody({ ...base, location: 0x40010002 })).ok).toBe(false);
  });

  it('rejects latIndex above 18000 and lonIndex above 35999', () => {
    const lat18001 = 0x80000000 + 18001 * 65536;
    expect(parse(packHeaderBody({ ...base, location: lat18001 }))).toEqual({ ok: false, reason: 'field' });
    const lon36000 = 0x80000000 + 36000;
    expect(parse(packHeaderBody({ ...base, location: lon36000 }))).toEqual({ ok: false, reason: 'field' });
  });

  it('rejects list 0 with an index and a list with index 0', () => {
    expect(parse(packHeaderBody({ ...base, location: 0x00000005 })).ok).toBe(false);
    expect(parse(packHeaderBody({ ...base, location: 0x00010000 })).ok).toBe(false);
  });

  it('accepts every headcount and hop count', () => {
    for (let headcount = 0; headcount < 32; headcount++) expect(parse(packHeaderBody({ ...base, headcount })).ok).toBe(true);
    for (const hopCount of [0, 1, 3, 255]) expect(parse(packHeaderBody({ ...base, hopCount })).ok).toBe(true);
  });

  it('packHeader throws when a value does not fit its field', () => {
    expect(() => packHeader({ ...base, headcount: 32 })).toThrow(RangeError);
    expect(() => packHeader({ ...base, alertType: 8 })).toThrow(RangeError);
    expect(() => packHeader({ ...base, messageId: -1 })).toThrow(RangeError);
    expect(() => packHeader({ ...base, location: 2 ** 32 })).toThrow(RangeError);
  });

  it('unpackHeader inverts packHeader for 32-bit locations with the top bit set', () => {
    const fields = { ...base, location: 0xfffffffe };
    expect(unpackHeader(packHeader(fields))).toEqual(fields);
  });
});

describe('location codec', () => {
  it('rounds coordinates to the 0.01 degree grid', () => {
    const g = gridFromLatLon(12.3456, -45.6789);
    expect(g).toEqual({ kind: 'grid', latIndex: 10235, lonIndex: 13432 });
    expect(gridToLatLon(g)).toEqual({ lat: 12.35, lon: -45.68 });
    expect(encodeLocation(g)).toBe(0xa7fb3478);
  });

  it('rounds half up despite float noise', () => {
    expect(gridToLatLon(gridFromLatLon(12.345, 0))).toEqual({ lat: 12.35, lon: 0 });
  });

  it('handles the poles and the antimeridian', () => {
    expect(gridFromLatLon(90, 0).latIndex).toBe(18000);
    expect(gridFromLatLon(-90, 0).latIndex).toBe(0);
    expect(gridToLatLon(gridFromLatLon(0, 180))).toEqual({ lat: 0, lon: -180 });
    expect(gridToLatLon(gridFromLatLon(0, 179.996))).toEqual({ lat: 0, lon: -180 });
    expect(gridFromLatLon(0, -180).lonIndex).toBe(0);
  });

  it('throws for out-of-range or non-numeric coordinates', () => {
    expect(() => gridFromLatLon(90.01, 0)).toThrow(RangeError);
    expect(() => gridFromLatLon(-90.01, 0)).toThrow(RangeError);
    expect(() => gridFromLatLon(0, 180.01)).toThrow(RangeError);
    expect(() => gridFromLatLon(Number.NaN, 0)).toThrow(RangeError);
  });

  it('round-trips none, place, and grid', () => {
    expect(decodeLocation(encodeLocation({ kind: 'none' }))).toEqual({ kind: 'none' });
    expect(decodeLocation(encodeLocation({ kind: 'place', listId: 1, index: 12 }))).toEqual({ kind: 'place', listId: 1, index: 12 });
    const g = gridFromLatLon(-33.87, 151.21);
    expect(decodeLocation(encodeLocation(g))).toEqual(g);
  });

  it('describes known and unknown places without guessing', () => {
    expect(describeLocation({ kind: 'place', listId: 1, index: 2 })).toBe('Shelter A');
    expect(describeLocation({ kind: 'place', listId: 1, index: 99 })).toBe('Place #99 (list 1)');
    expect(describeLocation({ kind: 'place', listId: 7, index: 3 })).toBe('Place #3 (list 7)');
  });
});

describe('bits', () => {
  it('converts bytes to MSB-first bits and back', () => {
    const bytes = fromHex('A55A01');
    const bits = bytesToBits(bytes);
    expect(Array.from(bits.slice(0, 8))).toEqual([1, 0, 1, 0, 0, 1, 0, 1]);
    expect(toHex(bitsToBytes(bits))).toBe('A55A01');
  });

  it('builds a 112-symbol frame', () => {
    const bits = frameBits(fromHex(EXAMPLES[0]!.bodyHex));
    expect(bits.length).toBe(FRAME_SYMBOLS);
    expect(FRAME_SYMBOLS).toBe(112);
  });
});
