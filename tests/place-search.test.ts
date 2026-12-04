import { describe, expect, it } from 'vitest';
import {
  filterPlaces,
  initialPlaceSearchState,
  isNoMatch,
  NO_MATCH_TEXT,
  placeOptions,
  placeSearchReduce,
  USE_COORDINATES_LABEL,
  type PlaceSearchEvent,
  type PlaceSearchResult,
  type PlaceSearchState,
} from '../src/app/place-search.ts';
import { DEFAULT_PLACE_LIST_ID, PLACE_LISTS } from '../src/core/generated/protocol.ts';
import { Prng } from '../src/sim/prng.ts';

// Feature: ui-ux-refresh, Property 8: Place filter is an order-preserving case-insensitive subsequence
// **Validates: Requirements 7.3, 7.4**

const ITERATIONS = 500;
const PLACES: readonly string[] = PLACE_LISTS[DEFAULT_PLACE_LIST_ID] ?? [];

/** Random characters, including regex metacharacters, to check the query is matched literally. */
const RANDOM_CHARS = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 .*+?()[]\\^$|-_\'';
const WHITESPACE = [' ', '\t', '\n', '\r', '\u00a0'];

function pick<T>(prng: Prng, items: readonly T[]): T {
  return items[prng.int(items.length)]!;
}

/** A non-empty substring of a random place name. */
function substringOfPlace(prng: Prng): string {
  const name = pick(prng, PLACES);
  const start = prng.int(name.length);
  const len = 1 + prng.int(name.length - start);
  return name.slice(start, start + len);
}

function flipCase(prng: Prng, s: string): string {
  return [...s].map((c) => (prng.next() < 0.5 ? c.toUpperCase() : c.toLowerCase())).join('');
}

function randomChars(prng: Prng, maxLen: number): string {
  const len = 1 + prng.int(maxLen);
  let out = '';
  for (let i = 0; i < len; i++) out += pick(prng, [...RANDOM_CHARS]);
  return out;
}

function blank(prng: Prng): string {
  const len = prng.int(4);
  let out = '';
  for (let i = 0; i < len; i++) out += pick(prng, WHITESPACE);
  return out;
}

function randomQuery(prng: Prng): string {
  switch (prng.int(6)) {
    case 0:
      return substringOfPlace(prng);
    case 1:
      return flipCase(prng, substringOfPlace(prng));
    case 2:
      return randomChars(prng, 6);
    case 3:
      return blank(prng);
    case 4:
      // A place substring with a stray random character spliced in.
      return flipCase(prng, substringOfPlace(prng) + randomChars(prng, 1));
    default:
      // Padding around a place substring: the query is not trimmed for matching.
      return pick(prng, WHITESPACE) + flipCase(prng, substringOfPlace(prng)) + pick(prng, WHITESPACE);
  }
}

/** Independent oracle: literal, case-insensitive containment via an escaped regex. */
function containsIgnoreCase(name: string, query: string): boolean {
  const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(escaped, 'i').test(name);
}

describe('Property 8: place filter is an order-preserving case-insensitive subsequence', () => {
  it('returns exactly the containing entries, in protocol order, and the full list for a blank query', () => {
    expect(PLACES.length).toBeGreaterThan(0);
    const full = PLACES.map((name, i) => ({ index: i + 1, name }));
    const prng = new Prng(0x91ac_e008);
    let strictSubsets = 0;
    let noMatches = 0;
    let blanks = 0;

    for (let n = 0; n < ITERATIONS; n++) {
      const query = randomQuery(prng);
      const result = filterPlaces(PLACES, query);

      // Order-preserving subsequence: strictly increasing 1-based indices that point at the right names.
      let prev = 0;
      for (const m of result) {
        expect(m.index, `query ${JSON.stringify(query)}`).toBeGreaterThan(prev);
        expect(m.index).toBeLessThanOrEqual(PLACES.length);
        expect(m.name).toBe(PLACES[m.index - 1]);
        prev = m.index;
      }

      if (query.trim() === '') {
        // Req 7.4: empty or whitespace-only query shows the full list in protocol order.
        blanks++;
        expect(result, `query ${JSON.stringify(query)}`).toEqual(full);
        continue;
      }

      // Req 7.3: included entries contain the query; excluded entries do not.
      const included = new Set(result.map((m) => m.index));
      PLACES.forEach((name, i) => {
        expect(included.has(i + 1), `query ${JSON.stringify(query)} vs ${JSON.stringify(name)}`).toBe(
          containsIgnoreCase(name, query),
        );
      });

      if (result.length === 0) noMatches++;
      else if (result.length < PLACES.length) strictSubsets++;
    }

    // The generator must exercise every branch of the property.
    expect(blanks).toBeGreaterThan(0);
    expect(noMatches).toBeGreaterThan(0);
    expect(strictSubsets).toBeGreaterThan(0);
  });
});

/** Apply `events` in order and return the last transition (the initial state with no outcome if empty). */
function run(state: PlaceSearchState, ...events: PlaceSearchEvent[]): PlaceSearchResult {
  let result: PlaceSearchResult = { state, outcome: { type: 'none' } };
  for (const event of events) result = placeSearchReduce(result.state, event);
  return result;
}

describe('place search combobox reducer', () => {
  const initial = initialPlaceSearchState(PLACES);
  const n = PLACES.length;
  const shelterA = PLACES.indexOf('Shelter A') + 1;
  const shelterB = PLACES.indexOf('Shelter B') + 1;

  it('starts closed, with an empty query, no highlight, and nothing committed', () => {
    expect(initial).toEqual({ places: PLACES, query: '', open: false, activeIndex: -1, committedIndex: null });
    expect(shelterA).toBeGreaterThan(0);
    expect(shelterB).toBe(shelterA + 1);
  });

  describe('ArrowDown and ArrowUp (Req 7.6)', () => {
    it('ArrowDown opens a closed list on the first row and wraps from the last row to the first', () => {
      const opened = run(initial, { type: 'arrowDown' });
      expect(opened.state.open).toBe(true);
      expect(opened.state.activeIndex).toBe(0);
      expect(opened.outcome).toEqual({ type: 'none' });

      const atLast = run(initial, ...Array<PlaceSearchEvent>(n).fill({ type: 'arrowDown' }));
      expect(atLast.state.activeIndex).toBe(n - 1);
      expect(run(atLast.state, { type: 'arrowDown' }).state.activeIndex).toBe(0);
    });

    it('ArrowUp opens a closed list on the last row and wraps from the first row to the last', () => {
      const opened = run(initial, { type: 'arrowUp' });
      expect(opened.state.open).toBe(true);
      expect(opened.state.activeIndex).toBe(n - 1);

      const atFirst = run(initial, { type: 'arrowDown' });
      expect(run(atFirst.state, { type: 'arrowUp' }).state.activeIndex).toBe(n - 1);
      expect(run(atFirst.state, { type: 'arrowDown' }, { type: 'arrowUp' }).state.activeIndex).toBe(0);
    });

    it('wraps within the filtered rows, not the full list', () => {
      const typed = run(initial, { type: 'input', query: 'shelter' }).state;
      expect(placeOptions(typed)).toHaveLength(2);
      const down = (k: number) => run(typed, ...Array<PlaceSearchEvent>(k).fill({ type: 'arrowDown' })).state.activeIndex;
      expect([down(1), down(2), down(3)]).toEqual([0, 1, 0]);
      expect(run(typed, { type: 'arrowUp' }, { type: 'arrowUp' }, { type: 'arrowUp' }).state.activeIndex).toBe(1);
    });
  });

  describe('Enter and pointer choice commit a listed entry (Req 7.5)', () => {
    it('Enter commits the highlighted option, shows its name, and closes the list', () => {
      const { state, outcome } = run(
        initial,
        { type: 'input', query: 'SHELTER' },
        { type: 'arrowDown' },
        { type: 'arrowDown' },
        { type: 'enter' },
      );
      expect(outcome).toEqual({ type: 'commit', index: shelterB });
      expect(state.committedIndex).toBe(shelterB);
      expect(state.query).toBe('Shelter B');
      expect(state.open).toBe(false);
      expect(state.activeIndex).toBe(-1);
    });

    it('Enter with no highlighted option, or with the list closed, changes nothing', () => {
      const typed = run(initial, { type: 'input', query: 'shelter' }).state;
      expect(run(typed, { type: 'enter' })).toEqual({ state: typed, outcome: { type: 'none' } });
      expect(run(initial, { type: 'enter' })).toEqual({ state: initial, outcome: { type: 'none' } });
    });

    it('choose commits the row at the given position, as a pointer or touch would', () => {
      const typed = run(initial, { type: 'input', query: 'shelter' }).state;
      const { state, outcome } = run(typed, { type: 'choose', position: 0 });
      expect(outcome).toEqual({ type: 'commit', index: shelterA });
      expect(state.committedIndex).toBe(shelterA);
      expect(state.query).toBe('Shelter A');
      expect(state.open).toBe(false);
      expect(run(typed, { type: 'choose', position: 5 })).toEqual({ state: typed, outcome: { type: 'none' } });
    });
  });

  describe('Escape (Req 7.6)', () => {
    it('closes the list and clears the highlight, keeping the query and the commit', () => {
      const committed = run(initial, { type: 'input', query: 'shelter' }, { type: 'choose', position: 0 }).state;
      const reopened = run(committed, { type: 'arrowDown' }).state;
      expect(reopened.open).toBe(true);

      const { state, outcome } = run(reopened, { type: 'escape' });
      expect(outcome).toEqual({ type: 'none' });
      expect(state.open).toBe(false);
      expect(state.activeIndex).toBe(-1);
      expect(state.query).toBe('Shelter A');
      expect(state.committedIndex).toBe(shelterA);
    });
  });

  describe('open (pointer or touch on the field, Req 7.4)', () => {
    it('shows the full list with no highlight for an empty query, keeping the commit', () => {
      const { state, outcome } = run(initial, { type: 'open' });
      expect(outcome).toEqual({ type: 'none' });
      expect(state).toEqual({ ...initial, open: true });
      expect(placeOptions(state)).toHaveLength(n);

      const committed = run(initial, { type: 'input', query: 'shelter' }, { type: 'choose', position: 0 }).state;
      expect(run(committed, { type: 'open' }).state).toEqual({ ...committed, open: true });
    });

    it('leaves an already open list and its highlight unchanged', () => {
      const highlighted = run(initial, { type: 'arrowDown' }, { type: 'arrowDown' }).state;
      expect(run(highlighted, { type: 'open' })).toEqual({ state: highlighted, outcome: { type: 'none' } });
    });
  });

  describe('editing after a commit (Req 7.8)', () => {
    it('clears the committed index once, until a listed entry is chosen again', () => {
      const committed = run(initial, { type: 'input', query: 'shelter' }, { type: 'choose', position: 0 }).state;
      expect(committed.committedIndex).toBe(shelterA);

      const edited = run(committed, { type: 'input', query: 'Shelter ' });
      expect(edited.outcome).toEqual({ type: 'commit', index: null });
      expect(edited.state.committedIndex).toBeNull();
      expect(edited.state.open).toBe(true);
      expect(edited.state.activeIndex).toBe(-1);

      // Further edits have nothing left to clear.
      const again = run(edited.state, { type: 'input', query: 'Shelter B' });
      expect(again.outcome).toEqual({ type: 'none' });
      expect(again.state.committedIndex).toBeNull();

      const recommitted = run(again.state, { type: 'arrowDown' }, { type: 'enter' });
      expect(recommitted.outcome).toEqual({ type: 'commit', index: shelterB });
      expect(recommitted.state.committedIndex).toBe(shelterB);
    });

    it('typing before any commit reports no outcome', () => {
      expect(run(initial, { type: 'input', query: 'road' }).outcome).toEqual({ type: 'none' });
    });
  });

  describe('no-match state (Req 7.9, 7.10)', () => {
    const noMatch = run(initial, { type: 'input', query: 'zzz' }).state;

    it('offers only the "Use Coordinates instead" row and the "No matching place" status text', () => {
      expect(NO_MATCH_TEXT).toBe('No matching place');
      expect(USE_COORDINATES_LABEL).toBe('Use Coordinates instead');
      expect(isNoMatch(noMatch)).toBe(true);
      expect(placeOptions(noMatch)).toEqual([{ kind: 'useCoordinates' }]);
    });

    it('a blank or matching query is never a no-match', () => {
      expect(isNoMatch(initial)).toBe(false);
      expect(isNoMatch(run(initial, { type: 'input', query: '   ' }).state)).toBe(false);
      expect(isNoMatch(run(initial, { type: 'input', query: 'road' }).state)).toBe(false);
    });

    it('ArrowDown and ArrowUp stay on the single row', () => {
      expect(run(noMatch, { type: 'arrowDown' }, { type: 'arrowDown' }).state.activeIndex).toBe(0);
      expect(run(noMatch, { type: 'arrowUp' }, { type: 'arrowUp' }).state.activeIndex).toBe(0);
    });

    it('activating the row by Enter or by pointer reports useCoordinates without committing a place', () => {
      const byEnter = run(noMatch, { type: 'arrowDown' }, { type: 'enter' });
      const byPointer = run(noMatch, { type: 'choose', position: 0 });
      for (const { state, outcome } of [byEnter, byPointer]) {
        expect(outcome).toEqual({ type: 'useCoordinates' });
        expect(state.committedIndex).toBeNull();
        expect(state.open).toBe(false);
        expect(state.activeIndex).toBe(-1);
        expect(state.query).toBe('zzz');
      }
    });
  });

  it('reset returns to the initial state with no outcome', () => {
    const committed = run(initial, { type: 'input', query: 'shelter' }, { type: 'choose', position: 1 }).state;
    expect(run(committed, { type: 'reset' })).toEqual({ state: initial, outcome: { type: 'none' } });
  });
});
