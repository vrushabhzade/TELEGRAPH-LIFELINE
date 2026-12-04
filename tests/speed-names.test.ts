import { describe, expect, it } from 'vitest';
import { speedDisplayName, speedEstimate, speedSecondary, speedShortName } from '../src/app/labels.ts';
import { estimateSeconds } from '../src/core/compose.ts';
import { SPEED_IDS, SPEEDS, type SpeedId } from '../src/core/generated/protocol.ts';
import { Prng } from '../src/sim/prng.ts';

const EXPECTED: Readonly<Record<SpeedId, { display: string; short: string; secondary: string; label: string }>> = {
  slow: { display: 'Standard (recommended)', short: 'Standard', secondary: '40 bit/s · ~9 s', label: 'Slow' },
  slower: { display: 'Extra reliable (slower)', short: 'Extra reliable', secondary: '20 bit/s · ~18 s', label: 'Slower' },
};

const ITERATIONS = 100;

describe('Feature: ui-ux-refresh, Property 12: Speed names and secondary text are fixed per profile', () => {
  // **Validates: Requirements 9.1, 9.2, 9.3, 9.8**
  it('every SpeedId maps to its fixed names, derived secondary text, and unchanged protocol label', () => {
    expect([...SPEED_IDS].sort()).toEqual(Object.keys(EXPECTED).sort());

    const rng = new Prng(0x5eed12);
    for (let i = 0; i < ITERATIONS; i++) {
      const id = SPEED_IDS[rng.int(SPEED_IDS.length)]!;
      const want = EXPECTED[id];

      // Req 9.1, 9.2: exact strings.
      expect(speedDisplayName(id)).toBe(want.display);
      expect(speedShortName(id)).toBe(want.short);
      expect(speedSecondary(id)).toBe(want.secondary);

      // Req 9.3: bit/s and seconds derive from SPEEDS and estimateSeconds.
      const seconds = Math.round(estimateSeconds(id));
      expect(speedEstimate(id)).toBe(`~${seconds} s`);
      expect(speedSecondary(id)).toBe(`${1000 / SPEEDS[id].symbolMs} bit/s · ~${seconds} s`);

      // Req 9.8: protocol labels unchanged.
      expect(SPEEDS[id].label).toBe(want.label);
    }
  });
});
