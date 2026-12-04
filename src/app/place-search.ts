// Place search model: a pure filter and a pure combobox reducer. No DOM access, so
// this module stays importable from Node tests. The combobox controller
// (place-combobox.ts) renders this state and wires it to the ARIA 1.2 pattern.
//
// The typed query lives only in PlaceSearchState, which the view keeps locally.
// The only value meant for the Alert is `committedIndex`, the 1-based protocol
// index of a listed place (Req 7.11). Nothing here writes to storage.

export interface PlaceMatch {
  /** 1-based protocol place index (array position 0 is index 1). */
  index: number;
  name: string;
}

/**
 * Every entry of `list` whose name contains `query`, compared case-insensitively,
 * in protocol order. An empty or whitespace-only query returns the full list
 * (Req 7.3, 7.4). The query is not trimmed for matching, so the result always
 * contains exactly the entries that contain the typed text.
 */
export function filterPlaces(list: readonly string[], query: string): PlaceMatch[] {
  const all = list.map((name, i) => ({ index: i + 1, name }));
  if (query.trim() === '') return all;
  const needle = query.toLowerCase();
  return all.filter((p) => p.name.toLowerCase().includes(needle));
}

/** One row of the listbox: a listed place, or the no-match "Use Coordinates instead" row. */
export type PlaceOption = { kind: 'place'; index: number; name: string } | { kind: 'useCoordinates' };

export const USE_COORDINATES_LABEL = 'Use Coordinates instead';
export const NO_MATCH_TEXT = 'No matching place';

/**
 * Combobox state. `places` is the built-in list the reducer filters (it never
 * changes after `initialPlaceSearchState`); it is carried in the state so the
 * reducer can wrap ArrowUp/ArrowDown and detect the no-match case without the
 * caller passing the list on every event.
 */
export interface PlaceSearchState {
  readonly places: readonly string[];
  /** Typed text. View-local: never put into the Alert or storage. */
  readonly query: string;
  /** Whether the listbox is shown. */
  readonly open: boolean;
  /** Position of the highlighted row in `placeOptions(state)`, or -1 for none. */
  readonly activeIndex: number;
  /** 1-based protocol index of the chosen place, or null until a listed entry is chosen. */
  readonly committedIndex: number | null;
}

export type PlaceSearchEvent =
  | { type: 'input'; query: string }
  | { type: 'arrowDown' }
  | { type: 'arrowUp' }
  | { type: 'enter' }
  | { type: 'escape' }
  /** Pointer or touch on the field: show the list without highlighting a row. */
  | { type: 'open' }
  /** Pointer or touch choice. `position` is the row's position in `placeOptions(state)`. */
  | { type: 'choose'; position: number }
  | { type: 'reset' };

/**
 * What the view must do after a transition:
 * - `commit`: the committed place changed; `index` is the new place index, or null when
 *   an edit cleared a previous commit (maps to `onCommit(index)`).
 * - `useCoordinates`: the user activated "Use Coordinates instead" (maps to `onUseCoordinates()`).
 */
export type PlaceSearchOutcome = { type: 'none' } | { type: 'commit'; index: number | null } | { type: 'useCoordinates' };

export interface PlaceSearchResult {
  state: PlaceSearchState;
  outcome: PlaceSearchOutcome;
}

const NONE: PlaceSearchOutcome = { type: 'none' };

export function initialPlaceSearchState(places: readonly string[]): PlaceSearchState {
  return { places, query: '', open: false, activeIndex: -1, committedIndex: null };
}

/** True when the typed text matches no place (Req 7.9). A blank query never counts as no match. */
export function isNoMatch(state: PlaceSearchState): boolean {
  return state.query.trim() !== '' && filterPlaces(state.places, state.query).length === 0;
}

/**
 * The listbox rows for the current query: the matching places, or the single
 * "Use Coordinates instead" row when nothing matches (Req 7.9).
 */
export function placeOptions(state: PlaceSearchState): PlaceOption[] {
  if (isNoMatch(state)) return [{ kind: 'useCoordinates' }];
  return filterPlaces(state.places, state.query).map((p) => ({ kind: 'place', index: p.index, name: p.name }));
}

/** Commit or activate the row at `position`; out-of-range positions change nothing. */
function activate(state: PlaceSearchState, position: number): PlaceSearchResult {
  const option = placeOptions(state)[position];
  if (!option) return { state, outcome: NONE };
  if (option.kind === 'useCoordinates') {
    return { state: { ...state, open: false, activeIndex: -1 }, outcome: { type: 'useCoordinates' } };
  }
  return {
    state: { ...state, query: option.name, open: false, activeIndex: -1, committedIndex: option.index },
    outcome: { type: 'commit', index: option.index },
  };
}

/**
 * Pure combobox reducer (ARIA 1.2 combobox with list autocomplete, manual selection).
 * - `input`: set the query, open the list, clear the highlight. Clears a previous commit
 *   and reports `commit` with `index: null` (Req 7.8).
 * - `arrowDown` / `arrowUp`: open the list if closed (highlighting the first / last row),
 *   otherwise move the highlight, wrapping at both ends (Req 7.6).
 * - `enter`: commit the highlighted place, or report `useCoordinates` on that row (Req 7.5, 7.9).
 *   With no highlight, nothing changes.
 * - `escape`: close the list and clear the highlight; the query and commit stay.
 * - `open`: show the list (touch users have no ArrowDown). An already open list keeps its
 *   highlight; the query and commit stay.
 * - `choose`: pointer/touch equivalent of highlighting a row and pressing Enter (Req 7.5).
 * - `reset`: back to the initial state. Reports no outcome, because the caller asked for it.
 */
export function placeSearchReduce(state: PlaceSearchState, event: PlaceSearchEvent): PlaceSearchResult {
  switch (event.type) {
    case 'input': {
      const cleared = state.committedIndex !== null;
      return {
        state: { ...state, query: event.query, open: true, activeIndex: -1, committedIndex: null },
        outcome: cleared ? { type: 'commit', index: null } : NONE,
      };
    }
    case 'arrowDown': {
      const n = placeOptions(state).length;
      if (n === 0) return { state: { ...state, open: true, activeIndex: -1 }, outcome: NONE };
      const next = !state.open || state.activeIndex < 0 ? 0 : (state.activeIndex + 1) % n;
      return { state: { ...state, open: true, activeIndex: next }, outcome: NONE };
    }
    case 'arrowUp': {
      const n = placeOptions(state).length;
      if (n === 0) return { state: { ...state, open: true, activeIndex: -1 }, outcome: NONE };
      const next = !state.open || state.activeIndex <= 0 ? n - 1 : state.activeIndex - 1;
      return { state: { ...state, open: true, activeIndex: next }, outcome: NONE };
    }
    case 'enter':
      if (!state.open) return { state, outcome: NONE };
      return activate(state, state.activeIndex);
    case 'escape':
      return { state: { ...state, open: false, activeIndex: -1 }, outcome: NONE };
    case 'open':
      if (state.open) return { state, outcome: NONE };
      return { state: { ...state, open: true, activeIndex: -1 }, outcome: NONE };
    case 'choose':
      return activate(state, event.position);
    case 'reset':
      return { state: initialPlaceSearchState(state.places), outcome: NONE };
  }
}
