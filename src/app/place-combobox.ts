// Place combobox controller: renders the pure place-search model (place-search.ts)
// as an ARIA 1.2 combobox with list autocomplete and manual selection
// (Req 7.1, 7.2, 7.5-7.10).
//
// The typed query stays inside this controller. Callers only see the committed
// 1-based protocol place index through onCommit / getSelectedIndex, so the typed
// text never reaches the Alert or storage (Req 7.11).

import { append, h, replaceChildren, show } from './dom.ts';
import { Check, MapPin, Search, icon } from './icons.ts';
import {
  NO_MATCH_TEXT,
  USE_COORDINATES_LABEL,
  initialPlaceSearchState,
  isNoMatch,
  placeOptions,
  placeSearchReduce,
  type PlaceOption,
  type PlaceSearchEvent,
  type PlaceSearchState,
} from './place-search.ts';

export const PLACE_SEARCH_ID = 'place-search';
export const PLACE_LISTBOX_ID = 'place-listbox';
export const PLACE_HINT_TEXT = 'Choose a place from the list';

const LABEL_ID = 'place-search-label';
const STATUS_ID = 'place-status';
const HINT_ID = 'place-hint';

/** Stable option id: `place-opt-N` for protocol place index N, or the "Use Coordinates instead" row. */
export function placeOptionId(option: PlaceOption): string {
  return option.kind === 'place' ? `place-opt-${option.index}` : 'place-opt-use-coordinates';
}

export interface PlaceSearchController {
  /** Wrapper: label, input[role=combobox], status, ul[role=listbox], and hint. */
  el: HTMLElement;
  /** Committed place index, or null until a listed entry is chosen. */
  getSelectedIndex(): number | null;
  /** Called when the committed index changes: a new place, or null after an edit clears it. */
  onCommit(fn: (index: number | null) => void): void;
  /** Called when the user activates "Use Coordinates instead". */
  onUseCoordinates(fn: () => void): void;
  /** Clear the query and the commit, and close the list. Does not call onCommit. */
  reset(): void;
  /** Disable or enable the field. Disabling closes the list. */
  setDisabled(disabled: boolean): void;
  focus(): void;
}

export function createPlaceCombobox(places: readonly string[], label = 'Built-in place'): PlaceSearchController {
  let state: PlaceSearchState = initialPlaceSearchState(places);
  const commitListeners: ((index: number | null) => void)[] = [];
  const useCoordsListeners: (() => void)[] = [];
  // True between a pointer press on the listbox and the resulting click, so the
  // input's blur does not close the list before the click commits.
  let pressing = false;

  const input = h('input', {
    id: PLACE_SEARCH_ID,
    type: 'text',
    role: 'combobox',
    'aria-autocomplete': 'list',
    'aria-expanded': 'false',
    'aria-controls': PLACE_LISTBOX_ID,
    autocomplete: 'off',
    autocapitalize: 'off',
    spellcheck: 'false',
    enterkeyhint: 'done',
  });
  const listbox = h('ul', { id: PLACE_LISTBOX_ID, role: 'listbox', class: 'place-listbox', 'aria-labelledby': LABEL_ID, hidden: true });
  const status = h('p', { id: STATUS_ID, role: 'status', class: 'hint place-status' });
  const hint = h('p', { id: HINT_ID, class: 'hint' }, PLACE_HINT_TEXT);

  const el = h(
    'div',
    { class: 'field place-combobox' },
    h('label', { id: LABEL_ID, for: PLACE_SEARCH_ID }, label),
    h('div', { class: 'place-combobox-input' }, icon(Search, { size: 20, class: 'place-search-icon' }), input),
    status,
    listbox,
    hint,
  );

  function dispatch(event: PlaceSearchEvent): void {
    const result = placeSearchReduce(state, event);
    state = result.state;
    render(event.type === 'arrowDown' || event.type === 'arrowUp');
    const { outcome } = result;
    if (outcome.type === 'commit') for (const fn of commitListeners) fn(outcome.index);
    else if (outcome.type === 'useCoordinates') for (const fn of useCoordsListeners) fn();
  }

  function renderOption(option: PlaceOption, position: number): HTMLLIElement {
    const committed = option.kind === 'place' && option.index === state.committedIndex;
    const li = h('li', {
      id: placeOptionId(option),
      role: 'option',
      class: option.kind === 'place' ? 'place-option' : 'place-option place-option-action',
      'aria-selected': committed ? 'true' : 'false',
      'data-position': position,
    });
    if (option.kind === 'place') {
      // The check icon marks only the committed entry (Req 4.2, 4.3); the empty slot keeps names aligned.
      append(li, committed ? icon(Check, { size: 20, class: 'place-check' }) : h('span', { class: 'place-check', 'aria-hidden': 'true' }), option.name);
    } else {
      append(li, icon(MapPin, { size: 20, class: 'place-check' }), USE_COORDINATES_LABEL);
    }
    if (position === state.activeIndex) li.classList.add('is-active');
    return li;
  }

  function render(scrollActive: boolean): void {
    if (input.value !== state.query) input.value = state.query;

    const options = placeOptions(state);
    const expanded = state.open && options.length > 0;
    replaceChildren(listbox, ...(expanded ? options.map(renderOption) : []));
    show(listbox, expanded);
    input.setAttribute('aria-expanded', String(expanded));

    const active = expanded ? options[state.activeIndex] : undefined;
    if (active) input.setAttribute('aria-activedescendant', placeOptionId(active));
    else input.removeAttribute('aria-activedescendant');
    if (active && scrollActive) listbox.querySelector('.is-active')?.scrollIntoView({ block: 'nearest' });

    // The status sits outside the listbox, which may only hold options (Req 7.9).
    const statusText = isNoMatch(state) ? NO_MATCH_TEXT : '';
    if (status.textContent !== statusText) status.textContent = statusText;

    // Hint while nothing is committed (Req 7.7), linked to the field only while shown.
    const uncommitted = state.committedIndex === null;
    show(hint, uncommitted);
    if (uncommitted) input.setAttribute('aria-describedby', `${HINT_ID} ${STATUS_ID}`);
    else input.setAttribute('aria-describedby', STATUS_ID);
  }

  input.addEventListener('input', () => dispatch({ type: 'input', query: input.value }));
  input.addEventListener('click', () => dispatch({ type: 'open' }));
  input.addEventListener('keydown', (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.isComposing) return;
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        dispatch({ type: 'arrowDown' });
        break;
      case 'ArrowUp':
        e.preventDefault();
        dispatch({ type: 'arrowUp' });
        break;
      case 'Enter':
        if (!state.open) return;
        e.preventDefault();
        dispatch({ type: 'enter' });
        break;
      case 'Escape':
        if (!state.open) return;
        e.preventDefault();
        dispatch({ type: 'escape' });
        break;
    }
  });
  input.addEventListener('focus', () => {
    pressing = false;
  });
  input.addEventListener('blur', () => {
    if (!pressing && state.open) dispatch({ type: 'escape' });
  });

  // Keep focus in the input while an option is pressed, so blur cannot close the list first.
  listbox.addEventListener('pointerdown', () => {
    pressing = true;
  });
  listbox.addEventListener('pointercancel', () => {
    pressing = false;
  });
  listbox.addEventListener('mousedown', (e) => e.preventDefault());
  // One click handler covers mouse, pen, and touch taps (Req 7.5).
  listbox.addEventListener('click', (e) => {
    pressing = false;
    const li = e.target instanceof Element ? e.target.closest<HTMLElement>('[role="option"]') : null;
    if (!li || !listbox.contains(li)) return;
    dispatch({ type: 'choose', position: Number(li.dataset.position) });
  });

  render(false);

  return {
    el,
    getSelectedIndex: () => state.committedIndex,
    onCommit(fn) {
      commitListeners.push(fn);
    },
    onUseCoordinates(fn) {
      useCoordsListeners.push(fn);
    },
    reset() {
      pressing = false;
      dispatch({ type: 'reset' });
    },
    setDisabled(disabled) {
      input.disabled = disabled;
      if (disabled && state.open) dispatch({ type: 'escape' });
    },
    focus() {
      input.focus();
    },
  };
}
