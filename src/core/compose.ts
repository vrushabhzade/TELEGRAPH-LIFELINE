/**
 * Compose-screen logic without the DOM: validation, rounding preview, and
 * building the Alert. Only enumerated and bounded values reach the payload.
 */
import type { Alert } from './frame.ts';
import {
  HEADCOUNT_BITS,
  LOCATION,
  PLACE_LISTS,
  SPEEDS,
  isAlertType,
  type AlertType,
  type SpeedId,
} from './generated/protocol.ts';
import { gridFromLatLon, gridToLatLon, type Location } from './location.ts';
import { transmissionSeconds } from './modem/encoder.ts';

export const HEADCOUNT_MAX = 2 ** HEADCOUNT_BITS - 1;

export type LocationChoice =
  | { mode: 'none' }
  | { mode: 'place'; listId: number; index: number }
  | { mode: 'coords'; lat: string; lon: string };

export interface ComposeState {
  alertType: AlertType | null;
  headcount: number;
  location: LocationChoice;
  speed: SpeedId;
}

export interface ComposeErrors {
  alertType?: string;
  headcount?: string;
  place?: string;
  lat?: string;
  lon?: string;
}

export interface ComposeCheck {
  ok: boolean;
  errors: ComposeErrors;
  location: Location | null;
  /** Rounded coordinates the receiver will see, when using coordinates. */
  rounded: { lat: number; lon: number } | null;
}

const NUMBER_RE = /^[+-]?(\d+([.,]\d*)?|[.,]\d+)$/;

/** Parse a typed decimal-degree value. Accepts "." or "," as the decimal separator. */
export function parseCoordinate(text: string, kind: 'lat' | 'lon'): { value: number } | { error: string } {
  const t = text.trim();
  const limit = kind === 'lat' ? LOCATION.grid.latOffsetDeg : LOCATION.grid.lonOffsetDeg;
  const name = kind === 'lat' ? 'Latitude' : 'Longitude';
  if (t === '') return { error: `Enter ${name.toLowerCase()}` };
  if (!NUMBER_RE.test(t)) return { error: `${name} must be a number, like ${kind === 'lat' ? '12.35' : '-45.68'}` };
  const value = Number(t.replace(',', '.'));
  if (!Number.isFinite(value) || value < -limit || value > limit) {
    return { error: `${name} must be between -${limit} and ${limit}` };
  }
  return { value };
}

export function validateCompose(state: ComposeState): ComposeCheck {
  const errors: ComposeErrors = {};
  let location: Location | null = null;
  let rounded: { lat: number; lon: number } | null = null;

  if (state.alertType === null || !isAlertType(state.alertType)) errors.alertType = 'Choose an alert type';
  if (!Number.isInteger(state.headcount) || state.headcount < 0 || state.headcount > HEADCOUNT_MAX) {
    errors.headcount = `Headcount must be 0-${HEADCOUNT_MAX}`;
  }

  const loc = state.location;
  if (loc.mode === 'none') {
    location = { kind: 'none' };
  } else if (loc.mode === 'place') {
    const list = PLACE_LISTS[loc.listId];
    if (!list || !Number.isInteger(loc.index) || loc.index < 1 || loc.index > list.length) {
      errors.place = 'Choose a place';
    } else {
      location = { kind: 'place', listId: loc.listId, index: loc.index };
    }
  } else {
    const lat = parseCoordinate(loc.lat, 'lat');
    const lon = parseCoordinate(loc.lon, 'lon');
    if ('error' in lat) errors.lat = lat.error;
    if ('error' in lon) errors.lon = lon.error;
    if ('value' in lat && 'value' in lon) {
      const g = gridFromLatLon(lat.value, lon.value);
      location = g;
      rounded = gridToLatLon(g);
    }
  }

  return { ok: Object.keys(errors).length === 0 && location !== null, errors, location, rounded };
}

/** Build the alert to send. Throws if the state is invalid. */
export function buildAlert(state: ComposeState, messageId: number): Alert {
  const check = validateCompose(state);
  if (!check.ok || check.location === null || state.alertType === null) {
    throw new RangeError('compose state is not valid');
  }
  return {
    alertType: state.alertType,
    headcount: state.headcount,
    location: check.location,
    messageId,
    hopCount: 0,
  };
}

export function headcountLabel(n: number): string {
  if (n === 0) return 'Not specified';
  if (n === HEADCOUNT_MAX) return `${HEADCOUNT_MAX} or more`;
  return n === 1 ? '1 person' : `${n} people`;
}

/** Total airtime for one alert (all copies), in seconds. */
export function estimateSeconds(speed: SpeedId): number {
  return transmissionSeconds(SPEEDS[speed].symbolMs);
}
