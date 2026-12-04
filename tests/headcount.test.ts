import { describe, expect, it } from 'vitest';
import {
  HEADCOUNT_CHIPS,
  chipSelected,
  chipValue,
  clampHeadcount,
  headcountDisplay,
  minusDisabled,
  parseCount,
  plusDisabled,
  type ChipId,
} from '../src/app/headcount.ts';
import { HEADCOUNT_MAX } from '../src/core/compose.ts';
import { Prng } from '../src/sim/prng.ts';

const ITERATIONS = 500;

/**
 * Seeded real numbers spread over the cases the clamp must handle: large
 * negatives, small negatives and fractions around 0, fractions inside the
 * range (including exact .5 halves), values above HEADCOUNT_MAX, and the
 * non-finite values NaN and ±Infinity.
 */
function randomReal(prng: Prng): number {
  switch (prng.int(7)) {
    case 0:
      return -prng.next() * 1e9;
    case 1:
      return (prng.next() - 0.5) * 4;
    case 2:
      return prng.next() * (HEADCOUNT_MAX + 1);
    case 3:
      return prng.int(HEADCOUNT_MAX + 1) + 0.5 * (prng.int(3) - 1);
    case 4:
      return HEADCOUNT_MAX + prng.next() * 1e9;
    case 5:
      return HEADCOUNT_MAX + (prng.next() - 0.5) * 4;
    default:
      return [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, -0][prng.int(4)]!;
  }
}

// Feature: ui-ux-refresh, Property 4: Headcount clamp stays in range and is idempotent
// **Validates: Requirements 6.3, 6.4, 6.12**
describe('Property 4: headcount clamp stays in range and is idempotent', () => {
  it('clampHeadcount returns an integer in [0, HEADCOUNT_MAX] and is idempotent for any real', () => {
    const prng = new Prng(0x4ead_0004);
    for (let i = 0; i < ITERATIONS; i++) {
      const n = randomReal(prng);
      const c = clampHeadcount(n);
      expect(Number.isInteger(c), `clampHeadcount(${n}) = ${c} is not an integer`).toBe(true);
      expect(c, `clampHeadcount(${n})`).toBeGreaterThanOrEqual(0);
      expect(c, `clampHeadcount(${n})`).toBeLessThanOrEqual(HEADCOUNT_MAX);
      expect(clampHeadcount(c), `clampHeadcount twice on ${n}`).toBe(c);
    }
  });
});

/**
 * Seeded headcounts in [0, HEADCOUNT_MAX]. About a third of draws land on a
 * bound or its neighbour so both disabled states and both edges get exercised.
 */
function randomHeadcount(prng: Prng): number {
  if (prng.int(3) === 0) {
    return [0, 1, HEADCOUNT_MAX - 1, HEADCOUNT_MAX][prng.int(4)]!;
  }
  return prng.int(HEADCOUNT_MAX + 1);
}

// Feature: ui-ux-refresh, Property 5: Stepper bounds match the headcount
// **Validates: Requirements 6.5, 6.6**
describe('Property 5: stepper bounds match the headcount', () => {
  it('minus is disabled exactly at 0 and plus exactly at HEADCOUNT_MAX', () => {
    const prng = new Prng(0x4ead_0005);
    let sawMin = false;
    let sawMax = false;
    for (let i = 0; i < ITERATIONS; i++) {
      const h = randomHeadcount(prng);
      if (h === 0) sawMin = true;
      if (h === HEADCOUNT_MAX) sawMax = true;
      expect(minusDisabled(h), `minusDisabled(${h})`).toBe(h === 0);
      expect(plusDisabled(h), `plusDisabled(${h})`).toBe(h === HEADCOUNT_MAX);
    }
    expect(sawMin, 'generator produced headcount 0').toBe(true);
    expect(sawMax, 'generator produced HEADCOUNT_MAX').toBe(true);
  });
});

/**
 * The chip for each headcount, written out from Requirements 6.8 to 6.11
 * rather than derived from chipValue, so the test does not restate the code.
 */
const EXPECTED_CHIP_FOR: ReadonlyMap<number, ChipId> = new Map<number, ChipId>([
  [0, 'Unknown'],
  [1, '1'],
  [2, '2'],
  [3, '3'],
  [5, '5'],
  [10, '10+'],
]);

/**
 * Seeded headcounts in [0, HEADCOUNT_MAX]. Half the draws land on a chip
 * value so every chip is seen selected; the rest are uniform over the range.
 */
function randomChipHeadcount(prng: Prng): number {
  if (prng.int(2) === 0) {
    const values = [...EXPECTED_CHIP_FOR.keys()];
    return values[prng.int(values.length)]!;
  }
  return prng.int(HEADCOUNT_MAX + 1);
}

// Feature: ui-ux-refresh, Property 6: Exactly the matching quick chip is selected
// **Validates: Requirements 6.7, 6.9, 6.10, 6.11**
describe('Property 6: exactly the matching quick chip is selected', () => {
  it('shows the chips in the required order', () => {
    expect([...HEADCOUNT_CHIPS]).toEqual(['1', '2', '3', '5', '10+', 'Unknown']);
  });

  it('maps "10+" to exactly 10 and "Unknown" to 0, shown as "-"', () => {
    expect(chipValue('10+')).toBe(10);
    expect(chipValue('Unknown')).toBe(0);
    expect(headcountDisplay(0)).toBe('-');
  });

  it('selects the matching chip and no other for any headcount in range', () => {
    const prng = new Prng(0x4ead_0006);
    const seenSelected = new Set<ChipId>();
    for (let i = 0; i < ITERATIONS; i++) {
      const h = randomChipHeadcount(prng);
      const expected = EXPECTED_CHIP_FOR.get(h);
      const selected = HEADCOUNT_CHIPS.filter((chip) => chipSelected(chip, h));
      expect(selected, `selected chips for headcount ${h}`).toEqual(expected ? [expected] : []);
      for (const chip of HEADCOUNT_CHIPS) {
        expect(chipSelected(chip, h), `chipSelected(${chip}, ${h})`).toBe(chipValue(chip) === h);
      }
      for (const chip of selected) seenSelected.add(chip);
    }
    expect([...seenSelected].sort(), 'every chip was seen selected').toEqual([...HEADCOUNT_CHIPS].sort());
  });
});

const WHITESPACE = [' ', '\t', '\n', '  '] as const;

function randomPadding(prng: Prng): string {
  return prng.int(2) === 0 ? '' : WHITESPACE[prng.int(WHITESPACE.length)]!;
}

/**
 * Seeded integers spread over negatives, the in-range values (bounds weighted),
 * values just above HEADCOUNT_MAX, and huge values.
 */
function randomInteger(prng: Prng): number {
  switch (prng.int(5)) {
    case 0:
      return -1 - prng.int(1e6);
    case 1:
      return [0, 1, HEADCOUNT_MAX - 1, HEADCOUNT_MAX, HEADCOUNT_MAX + 1][prng.int(5)]!;
    case 2:
      return prng.int(HEADCOUNT_MAX + 1);
    case 3:
      return HEADCOUNT_MAX + 1 + prng.int(1000);
    default:
      return HEADCOUNT_MAX + prng.int(1e9);
  }
}

/** Base-10 text for n with an optional "+" sign, leading zeros, and outer whitespace. */
function integerText(prng: Prng, n: number): string {
  const sign = n < 0 ? '-' : ['', '+'][prng.int(2)]!;
  const zeros = '0'.repeat(prng.int(3));
  return `${randomPadding(prng)}${sign}${zeros}${Math.abs(n)}${randomPadding(prng)}`;
}

/** Text that is not a base-10 integer, from the cases in the task plus common near-misses. */
const NON_INTEGER_FIXED = [
  '',
  ' ',
  '\t\n',
  '1.5',
  'abc',
  '3x',
  '-',
  '+',
  '+-1',
  '--1',
  '1e3',
  '0x10',
  '1,000',
  '1 2',
  '.5',
  '5.',
  'NaN',
  'Infinity',
  '-Infinity',
] as const;

/** Junk that, inserted anywhere in an integer, keeps it from being an integer. */
const JUNK = ['.', 'x', 'e', ',', 'a', '-', '+', '_', '/'] as const;

/**
 * Seeded non-integer text: half from the fixed list, half built by inserting a
 * junk character into integer text, or whitespace strictly between two digits
 * (outer whitespace would be trimmed away and leave an integer).
 */
function randomNonIntegerText(prng: Prng): string {
  if (prng.int(2) === 0) return NON_INTEGER_FIXED[prng.int(NON_INTEGER_FIXED.length)]!;
  const digits = String(10 + prng.int(1e6));
  const sign = ['', '-', '+'][prng.int(3)]!;
  if (prng.int(3) === 0) {
    const at = 1 + prng.int(digits.length - 1);
    const ws = WHITESPACE[prng.int(WHITESPACE.length)]!;
    return `${sign}${digits.slice(0, at)}${ws}${digits.slice(at)}`;
  }
  const body = `${sign}${digits}`;
  const junk = JUNK[prng.int(JUNK.length)]!;
  // "-" or "+" at the very front of an unsigned number would make a valid sign.
  const minAt = (junk === '-' || junk === '+') && sign === '' ? 1 : 0;
  const at = minAt + prng.int(body.length + 1 - minAt);
  return `${randomPadding(prng)}${body.slice(0, at)}${junk}${body.slice(at)}${randomPadding(prng)}`;
}

// Feature: ui-ux-refresh, Property 7: Non-integer count text resets to zero
// **Validates: Requirements 6.12, 6.13**
describe('Property 7: non-integer count text resets to zero', () => {
  it('maps integer text to the parsed value clamped to [0, HEADCOUNT_MAX]', () => {
    const prng = new Prng(0x4ead_0007);
    for (let i = 0; i < ITERATIONS; i++) {
      const n = randomInteger(prng);
      const text = integerText(prng, n);
      const expected = n < 0 ? 0 : n > HEADCOUNT_MAX ? HEADCOUNT_MAX : n;
      expect(parseCount(text), `parseCount(${JSON.stringify(text)})`).toBe(expected);
      expect(parseCount(text), `parseCount(${JSON.stringify(text)}) vs clamp`).toBe(clampHeadcount(n));
    }
  });

  it('maps any non-integer text to 0, shown as "-"', () => {
    const prng = new Prng(0x4ead_0017);
    for (let i = 0; i < ITERATIONS; i++) {
      const text = randomNonIntegerText(prng);
      const h = parseCount(text);
      expect(h, `parseCount(${JSON.stringify(text)})`).toBe(0);
      expect(headcountDisplay(h)).toBe('-');
    }
  });
});
