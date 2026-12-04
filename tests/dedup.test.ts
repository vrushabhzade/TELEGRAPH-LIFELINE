import { describe, expect, it } from 'vitest';
import { AlertLog, LOG_KEY, MAX_LOG_ENTRIES, dedupKey } from '../src/core/dedup.ts';
import { parse } from '../src/core/frame.ts';
import { fromHex } from '../src/core/bits.ts';
import { EXAMPLES, type HeaderFields } from '../src/core/generated/protocol.ts';
import { MemoryStore } from '../src/core/storage.ts';
import { noiseLevelForSnr, simulateChannel } from '../src/sim/simulate.ts';
import { packHeaderBody } from '../src/core/frame.ts';

const meta = { speed: 'slow' as const, toneSnrDb: 30 };

function valid(header: HeaderFields) {
  const r = parse(packHeaderBody(header));
  if (!r.ok) throw new Error('fixture must be valid');
  return r;
}

describe('deduplication', () => {
  const h = EXAMPLES[0]!.fields;

  it('three copies of one frame give one entry with three copies heard', () => {
    const log = new AlertLog(new MemoryStore(), () => 1000);
    const r = valid(h);
    expect(log.accept(r.alert, r.header, meta).kind).toBe('new');
    expect(log.accept(r.alert, r.header, meta).kind).toBe('duplicate');
    expect(log.accept(r.alert, r.header, meta).kind).toBe('duplicate');
    expect(log.entries()).toHaveLength(1);
    expect(log.entries()[0]!.copiesHeard).toBe(3);
  });

  it('same message ID with different content gives two entries', () => {
    const log = new AlertLog(new MemoryStore(), () => 1000);
    const a = valid(h);
    const b = valid({ ...h, headcount: 4 });
    log.accept(a.alert, a.header, meta);
    expect(log.accept(b.alert, b.header, meta).kind).toBe('new');
    expect(log.entries()).toHaveLength(2);
  });

  it('a relayed copy (hop + 1) updates the existing entry and keeps the lowest hop', () => {
    const log = new AlertLog(new MemoryStore(), () => 1000);
    const relayed = valid({ ...h, hopCount: 2 });
    const direct = valid({ ...h, hopCount: 0 });
    log.accept(relayed.alert, relayed.header, meta);
    expect(log.accept(direct.alert, direct.header, meta).kind).toBe('duplicate');
    expect(log.entries()).toHaveLength(1);
    expect(log.entries()[0]!.minHop).toBe(0);
    expect(dedupKey(relayed.header)).toBe(dedupKey(direct.header));
  });

  it('the same key after the 10-minute window creates a new entry', () => {
    let t = 0;
    const log = new AlertLog(new MemoryStore(), () => t);
    const r = valid(h);
    log.accept(r.alert, r.header, meta);
    t = 599_000;
    expect(log.accept(r.alert, r.header, meta).kind).toBe('duplicate');
    t = 601_000; // window is measured from first heard
    expect(log.accept(r.alert, r.header, meta).kind).toBe('new');
    expect(log.entries()).toHaveLength(2);
  });

  it('survives a reload: entries persist and still dedup inside the window', () => {
    const store = new MemoryStore();
    let t = 5000;
    const log1 = new AlertLog(store, () => t);
    const r = valid(h);
    log1.accept(r.alert, r.header, meta);
    expect(store.get(LOG_KEY)).not.toBeNull();
    t = 60_000;
    const log2 = new AlertLog(store, () => t);
    expect(log2.entries()).toHaveLength(1);
    expect(log2.accept(r.alert, r.header, meta).kind).toBe('duplicate');
    expect(log2.entries()[0]!.copiesHeard).toBe(2);
  });

  it('keeps only the newest 50 entries', () => {
    const log = new AlertLog(new MemoryStore(), () => 1000);
    for (let id = 0; id < 60; id++) {
      const r = valid({ ...h, messageId: id });
      log.accept(r.alert, r.header, meta);
    }
    expect(log.entries()).toHaveLength(MAX_LOG_ENTRIES);
    expect(log.entries()[0]!.header.messageId).toBe(59);
  });

  it('ignores corrupted stored data', () => {
    const store = new MemoryStore();
    store.set(LOG_KEY, '{"not":"an array"');
    expect(new AlertLog(store).entries()).toHaveLength(0);
    store.set(LOG_KEY, JSON.stringify([{ key: 'x' }, null, 3]));
    expect(new AlertLog(store).entries()).toHaveLength(0);
  });

  it('rejects persisted entries whose alert does not match the validated header', () => {
    const store = new MemoryStore();
    const r = valid(h);
    const entry = {
      key: dedupKey(r.header),
      alert: { ...r.alert, headcount: r.alert.headcount + 1 },
      header: r.header,
      firstHeard: 1000,
      lastHeard: 1000,
      copiesHeard: 1,
      minHop: r.header.hopCount,
      speed: 'slow',
      toneSnrDb: 30,
    };
    store.set(LOG_KEY, JSON.stringify([entry]));
    expect(new AlertLog(store, () => 1000).entries()).toHaveLength(0);
  });

  it('a three-copy transmission through the simulator gives exactly one entry', () => {
    const r = simulateChannel({ header: h, noiseLevel: noiseLevelForSnr(10), distortion: 0, copies: 3, seed: 3 });
    const log = new AlertLog(new MemoryStore(), () => 1000);
    let copies = 0;
    for (const e of r.events) {
      if (!e.result.ok) continue;
      copies++;
      log.accept(e.result.alert, e.result.header, { speed: e.speed, toneSnrDb: e.toneSnrDb });
    }
    expect(copies).toBe(3);
    expect(log.entries()).toHaveLength(1);
    expect(log.entries()[0]!.copiesHeard).toBe(3);
    expect(log.entries()[0]!.header).toEqual(parse(fromHex(EXAMPLES[0]!.bodyHex)).ok ? h : null);
  });
});
