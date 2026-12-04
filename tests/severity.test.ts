import { describe, expect, it } from 'vitest';
import { ALERT_TYPES_BY_SEVERITY, severityOf, type Severity } from '../src/app/labels.ts';
import { ALERT_TYPE_LIST, AlertType } from '../src/core/generated/protocol.ts';
import { Prng } from '../src/sim/prng.ts';

// Feature: ui-ux-refresh, Property 3: Severity classification is total and orders the type list
// **Validates: Requirements 3.1, 3.2, 3.3, 3.6**

const ITERATIONS = 200;
const RANK: Readonly<Record<Severity, number>> = { critical: 0, caution: 1, safe: 2 };

/** Req 3.1-3.3, by alert type. */
const EXPECTED: Readonly<Record<AlertType, Severity>> = {
  [AlertType.TRAPPED]: 'critical',
  [AlertType.NEED_MEDICAL]: 'critical',
  [AlertType.NEED_WATER]: 'caution',
  [AlertType.ROAD_BLOCKED]: 'caution',
  [AlertType.SAFE]: 'safe',
};

function protocolIndex(code: AlertType): number {
  return ALERT_TYPE_LIST.findIndex((a) => a.code === code);
}

describe('Property 3: severity classification is total and orders the type list', () => {
  it('severityOf returns the required tier for any alert code', () => {
    const prng = new Prng(0x5e7e_0003);
    for (let n = 0; n < ITERATIONS; n++) {
      const { code } = ALERT_TYPE_LIST[prng.int(ALERT_TYPE_LIST.length)]!;
      const sev = severityOf(code);
      expect(Object.keys(RANK)).toContain(sev);
      expect(sev).toBe(EXPECTED[code]);
    }
  });

  it('ALERT_TYPES_BY_SEVERITY is a permutation of the protocol list', () => {
    const sorted = (xs: readonly { code: number }[]) => xs.map((a) => a.code).sort((a, b) => a - b);
    expect(sorted(ALERT_TYPES_BY_SEVERITY)).toEqual(sorted(ALERT_TYPE_LIST));
  });

  it('any earlier entry ranks no later than any later entry, protocol order within a tier', () => {
    const prng = new Prng(0x5e7e_0103);
    const n = ALERT_TYPES_BY_SEVERITY.length;
    for (let k = 0; k < ITERATIONS; k++) {
      const a = prng.int(n);
      const b = prng.int(n);
      const i = Math.min(a, b);
      const j = Math.max(a, b);
      if (i === j) continue;
      const early = ALERT_TYPES_BY_SEVERITY[i]!;
      const late = ALERT_TYPES_BY_SEVERITY[j]!;
      const rEarly = RANK[severityOf(early.code)];
      const rLate = RANK[severityOf(late.code)];
      expect(rEarly).toBeLessThanOrEqual(rLate);
      if (rEarly === rLate) {
        expect(protocolIndex(early.code)).toBeLessThan(protocolIndex(late.code));
      }
    }
  });
});
