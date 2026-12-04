import { describe, expect, it } from 'vitest';
import { alertLabel, speedShortName } from '../src/app/labels.ts';
import { buildPreview, composeStateFrom, peopleText, type SendFields } from '../src/app/preview.ts';
import { HEADCOUNT_MAX, estimateSeconds, headcountLabel, validateCompose } from '../src/core/compose.ts';
import {
  ALERT_TYPE_LIST,
  AlertType,
  DEFAULT_PLACE_LIST_ID,
  LOCATION,
  PLACE_LISTS,
  SPEED_IDS,
} from '../src/core/generated/protocol.ts';
import { Prng } from '../src/sim/prng.ts';

const SEPARATOR = ' · ';
const LOCATION_MODES = ['none', 'place', 'coords'] as const;
const PLACES = PLACE_LISTS[DEFAULT_PLACE_LIST_ID]!;

/** Strings parseCoordinate rejects regardless of the axis. */
const MALFORMED = ['', '   ', 'abc', '12.3.4', '1e5', '--5', '12,5,1', '.', '+', 'N 12'];

/** A coordinate string plus whether validateCompose should accept it. */
interface CoordCase {
  text: string;
  valid: boolean;
}

function coordinate(rng: Prng, limit: number): CoordCase {
  const roll = rng.int(10);
  if (roll < 6) {
    // In range, 0 to 6 decimals, sometimes with "," as the separator or padded with spaces.
    const value = rng.next() * 2 * limit - limit;
    let text = value.toFixed(rng.int(7));
    if (rng.int(4) === 0) text = text.replace('.', ',');
    if (rng.int(4) === 0) text = ` ${text} `;
    return { text, valid: true };
  }
  if (roll === 6) return { text: String(rng.int(2) === 0 ? limit : -limit), valid: true };
  if (roll === 7) {
    const beyond = limit + 0.01 + rng.next() * 100;
    return { text: (rng.int(2) === 0 ? beyond : -beyond).toFixed(2), valid: false };
  }
  return { text: MALFORMED[rng.int(MALFORMED.length)]!, valid: false };
}

function expectedPeople(headcount: number): string {
  if (headcount === 0) return 'people unknown';
  if (headcount === 1) return '1 person';
  if (headcount === HEADCOUNT_MAX) return `${HEADCOUNT_MAX}+ people`;
  return `${headcount} people`;
}

const ITERATIONS = 400;

describe('Feature: ui-ux-refresh, Property 1: Message preview segment structure', () => {
  // **Validates: Requirements 5.3, 5.4, 5.5, 5.6, 5.9, 5.11, 5.12, 5.13**
  it('label, people, location, and speed segments appear in order, joined by " · "', () => {
    const rng = new Prng(0x9e7101);
    const seenHeadcounts = new Set<number>();
    const seenCases = new Set<string>();

    for (let i = 0; i < ITERATIONS; i++) {
      const alert = ALERT_TYPE_LIST[rng.int(ALERT_TYPE_LIST.length)]!;
      const headcount = rng.int(HEADCOUNT_MAX + 1);
      const locationMode = LOCATION_MODES[rng.int(LOCATION_MODES.length)]!;
      const speed = SPEED_IDS[rng.int(SPEED_IDS.length)]!;
      // Place index 0 stands for "no committed place" (placeIndex null).
      const placeChoice = rng.int(PLACES.length + 1);
      const lat = coordinate(rng, LOCATION.grid.latOffsetDeg);
      const lon = coordinate(rng, LOCATION.grid.lonOffsetDeg);

      const fields: SendFields = {
        alertType: alert.code,
        headcount,
        locationMode,
        placeIndex: placeChoice === 0 ? null : placeChoice,
        lat: lat.text,
        lon: lon.text,
        speed,
      };
      const state = composeStateFrom(fields);
      const check = validateCompose(state);
      const preview = buildPreview(state, check);

      const expected: string[] = [alert.label, expectedPeople(headcount)];
      let caseKey: string = locationMode;
      if (locationMode === 'place') {
        // With no committed place there is no place name, so the segment is omitted.
        if (placeChoice !== 0) expected.push(PLACES[placeChoice - 1]!);
        caseKey += placeChoice === 0 ? ':uncommitted' : ':committed';
      } else if (locationMode === 'coords') {
        const valid = lat.valid && lon.valid;
        // validateCompose rounds only when both coordinates parse (Req 5.5, 5.9).
        expect(check.rounded !== null, `lat=${JSON.stringify(lat.text)} lon=${JSON.stringify(lon.text)}`).toBe(valid);
        if (valid && check.rounded !== null) {
          expected.push(`${check.rounded.lat.toFixed(2)}, ${check.rounded.lon.toFixed(2)}`);
        } else {
          expected.push('coordinates incomplete');
        }
        caseKey += valid ? ':valid' : ':invalid';
      }
      expected.push(`${speedShortName(speed)} ~${Math.round(estimateSeconds(speed))} s`);
      seenHeadcounts.add(headcount);
      seenCases.add(`${caseKey}:${speed}`);

      // Req 5.3: segments in order, joined by the separator, none empty.
      expect(preview).toBe(expected.join(SEPARATOR));
      const segments = preview.split(SEPARATOR);
      expect(segments).toEqual(expected);
      expect(segments.every((s) => s.length > 0)).toBe(true);
      expect(segments[0]).toBe(alertLabel(alert.code));
      // Req 5.4: the people segment is the preview wording.
      expect(segments[1]).toBe(peopleText(headcount));
    }

    // The seeded run reaches every headcount and every location case at both speeds.
    expect(seenHeadcounts.size).toBe(HEADCOUNT_MAX + 1);
    const cases = ['none', 'place:uncommitted', 'place:committed', 'coords:valid', 'coords:invalid'];
    for (const c of cases) for (const s of SPEED_IDS) expect(seenCases, `${c}:${s}`).toContain(`${c}:${s}`);
  });
});

/** Preview for the given fields; untouched coordinates default to empty strings. */
function previewOf(fields: Partial<SendFields> & Pick<SendFields, 'alertType' | 'headcount' | 'speed'>): string {
  const state = composeStateFrom({ locationMode: 'none', placeIndex: null, lat: '', lon: '', ...fields });
  return buildPreview(state, validateCompose(state));
}

describe('message preview examples', () => {
  it('peopleText uses the preview wording at the boundaries (Req 5.4)', () => {
    expect(peopleText(0)).toBe('people unknown');
    expect(peopleText(1)).toBe('1 person');
    expect(peopleText(2)).toBe('2 people');
    expect(peopleText(30)).toBe('30 people');
    expect(peopleText(31)).toBe('31+ people');
  });

  it('Trapped, 3 people, no location, slow (Req 5.7; "~9 s" estimate of Req 2.3)', () => {
    expect(previewOf({ alertType: AlertType.TRAPPED, headcount: 3, speed: 'slow' })).toBe(
      'Trapped · 3 people · Standard ~9 s',
    );
  });

  it('Need medical help, 31+ people, Shelter A, slower (Req 5.11)', () => {
    expect(PLACES[2 - 1]).toBe('Shelter A');
    expect(
      previewOf({
        alertType: AlertType.NEED_MEDICAL,
        headcount: 31,
        locationMode: 'place',
        placeIndex: 2,
        speed: 'slower',
      }),
    ).toBe('Need medical help · 31+ people · Shelter A · Extra reliable ~18 s');
  });

  it('Safe, 1 person, no location, slow (Req 5.12)', () => {
    expect(previewOf({ alertType: AlertType.SAFE, headcount: 1, speed: 'slow' })).toBe(
      'Safe · 1 person · Standard ~9 s',
    );
  });

  it('Need water, headcount 0, no location, slow (Req 5.13)', () => {
    expect(previewOf({ alertType: AlertType.NEED_WATER, headcount: 0, speed: 'slow' })).toBe(
      'Need water · people unknown · Standard ~9 s',
    );
  });

  it('asks for an alert type when none is chosen (Req 5.8)', () => {
    expect(previewOf({ alertType: null, headcount: 3, speed: 'slow' })).toBe('Choose an alert type');
  });
});

/** headcountLabel's own wording, used by the Listen view log (Req 5.10). */
function expectedLabel(headcount: number): string {
  if (headcount === 0) return 'Not specified';
  if (headcount === HEADCOUNT_MAX) return `${HEADCOUNT_MAX} or more`;
  return headcount === 1 ? '1 person' : `${headcount} people`;
}

/** Every headcount 0..HEADCOUNT_MAX in a seeded Fisher-Yates order. */
function shuffledHeadcounts(rng: Prng): number[] {
  const order = Array.from({ length: HEADCOUNT_MAX + 1 }, (_, i) => i);
  for (let i = order.length - 1; i > 0; i--) {
    const j = rng.int(i + 1);
    [order[i], order[j]] = [order[j]!, order[i]!];
  }
  return order;
}

describe('Feature: ui-ux-refresh, Property 2: Preview people wording is independent of headcountLabel', () => {
  // **Validates: Requirements 5.4, 5.10**
  it('peopleText and headcountLabel each keep their own wording, differing only at 0 and 31', () => {
    const rng = new Prng(0x9e7102);
    const rounds = 4; // 4 x 32 headcounts = 128 iterations
    let iterations = 0;
    const differing = new Set<number>();

    for (let r = 0; r < rounds; r++) {
      for (const headcount of shuffledHeadcounts(rng)) {
        iterations++;
        const preview = peopleText(headcount);
        const label = headcountLabel(headcount);
        expect(preview, `peopleText(${headcount})`).toBe(expectedPeople(headcount));
        expect(label, `headcountLabel(${headcount})`).toBe(expectedLabel(headcount));
        if (preview !== label) differing.add(headcount);
      }
    }

    expect(iterations).toBeGreaterThanOrEqual(100);
    // The wordings diverge exactly at the two boundaries and agree everywhere else.
    expect([...differing].sort((a, b) => a - b)).toEqual([0, HEADCOUNT_MAX]);
    expect(HEADCOUNT_MAX).toBe(31);
    expect([peopleText(0), headcountLabel(0)]).toEqual(['people unknown', 'Not specified']);
    expect([peopleText(31), headcountLabel(31)]).toEqual(['31+ people', '31 or more']);
  });
});
