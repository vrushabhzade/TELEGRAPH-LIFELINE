import { describe, expect, it } from 'vitest';
import { composeStateFrom, type SendFields } from '../src/app/preview.ts';
import { initialPlaceSearchState, placeSearchReduce } from '../src/app/place-search.ts';
import { HEADCOUNT_MAX, buildAlert, validateCompose, type ComposeState } from '../src/core/compose.ts';
import { pack } from '../src/core/frame.ts';
import {
  ALERT_TYPE_LIST,
  DEFAULT_PLACE_LIST_ID,
  LOCATION,
  MESSAGE_ID_BITS,
  PLACE_LISTS,
  SPEED_IDS,
} from '../src/core/generated/protocol.ts';
import { Prng } from '../src/sim/prng.ts';

const ITERATIONS = 200;
const PLACES = PLACE_LISTS[DEFAULT_PLACE_LIST_ID]!;

/** Characters that never appear in a place name, a JSON number, or an Alert key. */
const MARKER = '§';
const BODY_CHARS = 'abcdefghijklmnopqrstuvwxyz0123456789 ~#@¤';

/** Typed search text that starts and ends with MARKER, so it can never match a place name or Alert content. */
function typedText(rng: Prng): string {
  const len = 1 + rng.int(12);
  let body = '';
  for (let i = 0; i < len; i++) body += BODY_CHARS[rng.int(BODY_CHARS.length)];
  return `${MARKER}${body}${MARKER}`;
}

function placeFields(rng: Prng, placeIndex: number | null): SendFields {
  return {
    alertType: ALERT_TYPE_LIST[rng.int(ALERT_TYPE_LIST.length)]!.code,
    headcount: rng.int(32),
    locationMode: 'place',
    placeIndex,
    lat: '',
    lon: '',
    speed: SPEED_IDS[rng.int(SPEED_IDS.length)]!,
  };
}

describe('Property 9: Place mode encodes only the index, never the typed text', () => {
  /** **Validates: Requirements 7.8, 7.11** */
  it('builds { kind: place, listId, index } with no typed text, and editing after a commit clears the index', () => {
    const rng = new Prng(0x5049_0009);
    for (let i = 0; i < ITERATIONS; i++) {
      const index = 1 + rng.int(PLACES.length);
      const typed = typedText(rng);
      const messageId = rng.int(2 ** MESSAGE_ID_BITS);

      // Commit a listed place. With an empty query every place is listed in protocol order.
      const committed = placeSearchReduce(initialPlaceSearchState(PLACES), { type: 'choose', position: index - 1 });
      expect(committed.state.committedIndex).toBe(index);

      // The Alert carries only the committed index (Req 7.11).
      const fields = placeFields(rng, committed.state.committedIndex);
      const alert = buildAlert(composeStateFrom(fields), messageId);
      expect(alert.location).toEqual({ kind: 'place', listId: DEFAULT_PLACE_LIST_ID, index });
      const serialized = JSON.stringify(alert);
      expect(serialized).not.toContain(typed);
      expect(serialized).not.toContain(MARKER);

      // Editing the text after the commit clears the committed index (Req 7.8).
      const edited = placeSearchReduce(committed.state, { type: 'input', query: typed });
      expect(edited.state.committedIndex).toBeNull();
      expect(edited.outcome).toEqual({ type: 'commit', index: null });

      // With no committed index, no Alert can be built, so the typed text cannot be sent.
      expect(() => buildAlert(composeStateFrom({ ...fields, placeIndex: edited.state.committedIndex }), messageId)).toThrow(
        RangeError,
      );

      // Choosing a listed entry again restores a committed index.
      const cleared = placeSearchReduce(edited.state, { type: 'input', query: '' });
      const recommitted = placeSearchReduce(cleared.state, { type: 'choose', position: index - 1 });
      expect(recommitted.state.committedIndex).toBe(index);
    }
  });
});

/** A valid typed coordinate: in range, 0 to 4 decimals, "." or "," separator, optional surrounding spaces. */
function coordText(rng: Prng, limit: number): string {
  let text = ((rng.next() * 2 - 1) * limit).toFixed(rng.int(5));
  if (rng.int(2) === 1) text = text.replace('.', ',');
  if (rng.int(4) === 0) text = ` ${text} `;
  return text;
}

const LOCATION_MODES = ['none', 'place', 'coords'] as const;

describe('Property 18: A valid Compose_State builds the same Alert the app transmits', () => {
  /** **Validates: Requirements 1.2, 1.3** */
  it('composeStateFrom(fields) and the equivalent hand-built ComposeState give the same Alert and packed body', () => {
    const rng = new Prng(0x5049_0018);
    const messageIds = 2 ** MESSAGE_ID_BITS;
    let cases = 0;
    for (const mode of LOCATION_MODES) {
      for (const speed of SPEED_IDS) {
        for (let messageId = 0; messageId < messageIds; messageId++) {
          const alertType = ALERT_TYPE_LIST[rng.int(ALERT_TYPE_LIST.length)]!.code;
          const headcount = rng.int(HEADCOUNT_MAX + 1);
          const placeIndex = 1 + rng.int(PLACES.length);
          const lat = coordText(rng, LOCATION.grid.latOffsetDeg);
          const lon = coordText(rng, LOCATION.grid.lonOffsetDeg);

          // Send view fields. Fields that the mode does not use carry plausible leftovers.
          const fields: SendFields = {
            alertType,
            headcount,
            locationMode: mode,
            placeIndex: mode === 'place' ? placeIndex : rng.int(2) === 0 ? null : placeIndex,
            lat: mode === 'coords' ? lat : '',
            lon: mode === 'coords' ? lon : '',
            speed,
          };

          // The ComposeState the Send view built before this spec, written out by hand.
          const handBuilt: ComposeState =
            mode === 'none'
              ? { alertType, headcount, speed, location: { mode: 'none' } }
              : mode === 'place'
                ? { alertType, headcount, speed, location: { mode: 'place', listId: DEFAULT_PLACE_LIST_ID, index: placeIndex } }
                : { alertType, headcount, speed, location: { mode: 'coords', lat, lon } };

          // Precondition: the generated state is valid, so this checks the property and not the generator.
          expect(validateCompose(handBuilt).ok).toBe(true);

          const fromFields = buildAlert(composeStateFrom(fields), messageId);
          const expected = buildAlert(handBuilt, messageId);
          expect(fromFields).toEqual(expected);
          expect(fromFields.hopCount).toBe(0);
          expect(fromFields.messageId).toBe(messageId);

          // Stronger check: the bytes that go on air are identical.
          expect(Array.from(pack(fromFields))).toEqual(Array.from(pack(expected)));
          cases++;
        }
      }
    }
    expect(cases).toBe(LOCATION_MODES.length * SPEED_IDS.length * messageIds);
  });
});
