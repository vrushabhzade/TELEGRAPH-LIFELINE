// Message preview text and the Send view's field-to-state mapping. No DOM access,
// so this module stays importable from Node tests.
import { HEADCOUNT_MAX, type ComposeCheck, type ComposeState } from '../core/compose.ts';
import { DEFAULT_PLACE_LIST_ID, type AlertType, type SpeedId } from '../core/generated/protocol.ts';
import { placeName } from '../core/location.ts';
import { alertLabel, speedEstimate, speedShortName } from './labels.ts';

const SEPARATOR = ' · ';

/**
 * Preview-only people wording (Req 5.4). Deliberately independent of
 * `headcountLabel` in src/core/compose.ts, which keeps serving the Listen log
 * (Req 5.10). Assumes a headcount already clamped to [0, HEADCOUNT_MAX].
 */
export function peopleText(headcount: number): string {
  if (headcount === 0) return 'people unknown';
  if (headcount === 1) return '1 person';
  if (headcount === HEADCOUNT_MAX) return `${HEADCOUNT_MAX}+ people`;
  return `${headcount} people`;
}

/** Location segment, or null when the segment is omitted. */
function locationText(state: ComposeState, check: ComposeCheck): string | null {
  const loc = state.location;
  switch (loc.mode) {
    case 'none':
      return null;
    case 'place':
      // No committed place: nothing to name. The Place_Search hint covers this case (Req 7.7).
      return placeName(loc.listId, loc.index);
    case 'coords': {
      // validateCompose sets `rounded` only when both latitude and longitude parse.
      if (check.rounded === null) return 'coordinates incomplete';
      return `${check.rounded.lat.toFixed(2)}, ${check.rounded.lon.toFixed(2)}`;
    }
  }
}

/**
 * One-line summary of the alert (Req 5.3–5.9, 5.11–5.13): label, people,
 * location, and speed, joined by " · ". `check` must be `validateCompose(state)`.
 */
export function buildPreview(state: ComposeState, check: ComposeCheck): string {
  if (state.alertType === null) return 'Choose an alert type';
  const segments = [
    alertLabel(state.alertType),
    peopleText(state.headcount),
    locationText(state, check),
    `${speedShortName(state.speed)} ${speedEstimate(state.speed)}`,
  ];
  return segments.filter((s): s is string => s !== null && s !== '').join(SEPARATOR);
}

/** The Send view's local fields. The typed place query is deliberately absent (Req 7.11). */
export interface SendFields {
  alertType: AlertType | null;
  headcount: number;
  locationMode: 'none' | 'place' | 'coords';
  /** 1-based protocol index of the committed place, or null until a listed entry is chosen. */
  placeIndex: number | null;
  lat: string;
  lon: string;
  speed: SpeedId;
}

/**
 * Pure mapping from the Send view's fields to a ComposeState. Place mode without a
 * committed index maps to index 0, which `validateCompose` rejects, so Send stays
 * disabled (Req 7.7). Only the place index reaches the Alert (Req 1.3, 7.11).
 */
export function composeStateFrom(fields: SendFields): ComposeState {
  const base = { alertType: fields.alertType, headcount: fields.headcount, speed: fields.speed };
  switch (fields.locationMode) {
    case 'none':
      return { ...base, location: { mode: 'none' } };
    case 'place':
      return { ...base, location: { mode: 'place', listId: DEFAULT_PLACE_LIST_ID, index: fields.placeIndex ?? 0 } };
    case 'coords':
      return { ...base, location: { mode: 'coords', lat: fields.lat, lon: fields.lon } };
  }
}
