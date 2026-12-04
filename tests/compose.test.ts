import { describe, expect, it } from 'vitest';
import {
  HEADCOUNT_MAX,
  buildAlert,
  estimateSeconds,
  headcountLabel,
  parseCoordinate,
  validateCompose,
  type ComposeState,
} from '../src/core/compose.ts';
import { pack } from '../src/core/frame.ts';
import { toHex } from '../src/core/bits.ts';
import { AlertType } from '../src/core/generated/protocol.ts';
import { MemoryStore } from '../src/core/storage.ts';
import { MessageIdAllocator, RECENT_ID_COUNT } from '../src/core/msgid.ts';

const base: ComposeState = { alertType: AlertType.NEED_WATER, headcount: 0, location: { mode: 'none' }, speed: 'slow' };

describe('compose validation', () => {
  it('requires an alert type before sending', () => {
    const r = validateCompose({ ...base, alertType: null });
    expect(r.ok).toBe(false);
    expect(r.errors.alertType).toBeDefined();
    expect(validateCompose(base).ok).toBe(true);
  });

  it('accepts headcount 0-31 only', () => {
    expect(HEADCOUNT_MAX).toBe(31);
    for (const h of [0, 1, 30, 31]) expect(validateCompose({ ...base, headcount: h }).ok).toBe(true);
    for (const h of [-1, 32, 1.5]) expect(validateCompose({ ...base, headcount: h }).ok).toBe(false);
    expect(headcountLabel(0)).toBe('Not specified');
    expect(headcountLabel(31)).toBe('31 or more');
    expect(headcountLabel(3)).toBe('3 people');
  });

  it('validates place choices against the built-in list', () => {
    expect(validateCompose({ ...base, location: { mode: 'place', listId: 1, index: 2 } }).ok).toBe(true);
    expect(validateCompose({ ...base, location: { mode: 'place', listId: 1, index: 0 } }).ok).toBe(false);
    expect(validateCompose({ ...base, location: { mode: 'place', listId: 1, index: 13 } }).ok).toBe(false);
    expect(validateCompose({ ...base, location: { mode: 'place', listId: 9, index: 1 } }).ok).toBe(false);
  });

  it('rounds typed coordinates and shows the rounded value', () => {
    const r = validateCompose({ ...base, location: { mode: 'coords', lat: ' 12.3456 ', lon: '-45,6789' } });
    expect(r.ok).toBe(true);
    expect(r.rounded).toEqual({ lat: 12.35, lon: -45.68 });
    expect(r.location).toEqual({ kind: 'grid', latIndex: 10235, lonIndex: 13432 });
  });

  it('rejects non-numeric and out-of-range coordinates with inline errors', () => {
    const bad: [string, string, 'lat' | 'lon'][] = [
      ['', '10', 'lat'],
      ['abc', '10', 'lat'],
      ['12.3.4', '10', 'lat'],
      ['90.5', '10', 'lat'],
      ['-91', '10', 'lat'],
      ['10', '181', 'lon'],
      ['10', '1e2', 'lon'],
      ['10', 'Infinity', 'lon'],
    ];
    for (const [lat, lon, field] of bad) {
      const r = validateCompose({ ...base, location: { mode: 'coords', lat, lon } });
      expect(r.ok, `${lat},${lon}`).toBe(false);
      expect(r.errors[field], `${lat},${lon}`).toBeDefined();
    }
    expect(parseCoordinate('90', 'lat')).toEqual({ value: 90 });
    expect(parseCoordinate('-180', 'lon')).toEqual({ value: -180 });
  });

  it('builds a payload with only enumerated and bounded fields', () => {
    const alert = buildAlert({ ...base, alertType: AlertType.NEED_MEDICAL, headcount: 3, location: { mode: 'place', listId: 1, index: 2 } }, 0x5a);
    expect(Object.keys(alert).sort()).toEqual(['alertType', 'headcount', 'hopCount', 'location', 'messageId']);
    expect(toHex(pack(alert))).toBe('0143000100025A0056C6');
    expect(() => buildAlert({ ...base, alertType: null }, 1)).toThrow(RangeError);
  });

  it('estimates the total transmission time', () => {
    expect(estimateSeconds('slow')).toBeCloseTo(8.9);
    expect(estimateSeconds('slower')).toBeCloseTo(17.8);
  });
});

describe('message ID allocation', () => {
  it('uses crypto randomness by default and returns bytes', () => {
    const a = new MessageIdAllocator(new MemoryStore());
    for (let i = 0; i < 100; i++) {
      const id = a.next();
      expect(Number.isInteger(id) && id >= 0 && id <= 255).toBe(true);
    }
  });

  it('never repeats one of the last 16 IDs, even when the random source collides', () => {
    // Stub that keeps returning a few values, forcing collisions.
    let i = 0;
    const seq = [5, 5, 5, 7, 5, 7, 9];
    const a = new MessageIdAllocator(new MemoryStore(), () => seq[i++ % seq.length]!);
    const ids: number[] = [];
    for (let n = 0; n < 200; n++) {
      const id = a.next();
      expect(ids.slice(-RECENT_ID_COUNT)).not.toContain(id);
      ids.push(id);
    }
  });

  it('handles a random source that always returns the same value', () => {
    const a = new MessageIdAllocator(new MemoryStore(), () => 42);
    const ids = Array.from({ length: 40 }, () => a.next());
    for (let n = RECENT_ID_COUNT; n < ids.length; n++) {
      expect(ids.slice(n - RECENT_ID_COUNT, n)).not.toContain(ids[n]);
    }
  });

  it('persists recent IDs across instances', () => {
    const store = new MemoryStore();
    const a = new MessageIdAllocator(store, () => 1);
    a.next();
    const b = new MessageIdAllocator(store, () => 1);
    expect(b.next()).not.toBe(1);
  });

  it('remembers own sent keys for the dedup window', () => {
    let t = 1_000_000;
    const a = new MessageIdAllocator(new MemoryStore(), undefined, () => t);
    a.recordSentKey('1:2:3:4');
    expect(a.isOwnKey('1:2:3:4')).toBe(true);
    t += 601_000;
    expect(a.isOwnKey('1:2:3:4')).toBe(false);
  });
});
