/**
 * One-shot device position for the Coordinates panel's "Use my GPS" button.
 *
 * Nothing here runs on import: `navigator.geolocation` is only read inside the
 * functions, and `getCurrentPosition` is only called from the button click (Req 8.4).
 * Globals are read through `globalThis` with optional access so the module also
 * imports cleanly under Node for unit tests.
 */

export interface GeoResult {
  lat: number;
  lon: number;
}

export type GeoFailure =
  | { kind: 'denied' } // PERMISSION_DENIED
  | { kind: 'unavailable' } // POSITION_UNAVAILABLE
  | { kind: 'timeout' } // TIMEOUT or our own deadline
  | { kind: 'unsupported' };

const DEFAULT_TIMEOUT_MS = 20000;

// GeolocationPositionError codes, written out so Node (no DOM globals) can use them.
const PERMISSION_DENIED = 1;
const TIMEOUT = 3;

interface GeoGlobals {
  isSecureContext?: boolean;
  navigator?: { geolocation?: Geolocation };
}

/** The Geolocation object, or undefined outside a secure context or when the API is missing. */
function geolocation(): Geolocation | undefined {
  const g = globalThis as GeoGlobals;
  if (g.isSecureContext !== true) return undefined;
  return g.navigator?.geolocation ?? undefined;
}

/** Feature-detect; true only in a secure context with navigator.geolocation. */
export function geolocationAvailable(): boolean {
  return geolocation() !== undefined;
}

function failureFromCode(code: number): GeoFailure {
  if (code === PERMISSION_DENIED) return { kind: 'denied' };
  if (code === TIMEOUT) return { kind: 'timeout' };
  // POSITION_UNAVAILABLE (2), and any unknown code, mean "no fix".
  return { kind: 'unavailable' };
}

/**
 * Request the position once. Resolves with decimal degrees, rejects with a GeoFailure.
 * A defensive timer rejects with `timeout` if the browser never calls back (Req 8.10).
 * The promise settles exactly once, and the timer is cleared when it does.
 */
export function getCurrentPosition(timeoutMs: number = DEFAULT_TIMEOUT_MS): Promise<GeoResult> {
  return new Promise<GeoResult>((resolve, reject) => {
    const geo = geolocation();
    if (!geo) {
      reject({ kind: 'unsupported' } satisfies GeoFailure);
      return;
    }

    let settled = false;
    const timer = setTimeout(() => {
      finish(() => reject({ kind: 'timeout' } satisfies GeoFailure));
    }, timeoutMs);
    // The timer callback is async, so `finish` is always initialised before it runs.
    const finish = (fn: () => void): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn();
    };

    try {
      geo.getCurrentPosition(
        (pos) => {
          finish(() => resolve({ lat: pos.coords.latitude, lon: pos.coords.longitude }));
        },
        (err) => {
          finish(() => reject(failureFromCode(err.code)));
        },
        { enableHighAccuracy: true, timeout: timeoutMs },
      );
    } catch {
      // Some embedded browsers throw instead of calling the error callback.
      finish(() => reject({ kind: 'unavailable' } satisfies GeoFailure));
    }
  });
}

/** Map a failure to the fixed user-facing message. Total over GeoFailure. */
export function geoErrorMessage(f: GeoFailure): string {
  switch (f.kind) {
    case 'denied':
      return 'Location permission is off. Allow it in browser settings or type the coordinates.';
    case 'unavailable':
      return 'Position unavailable. Move near a window or type the coordinates.';
    case 'timeout':
      return 'Getting a position took too long. Try again or type the coordinates.';
    case 'unsupported':
      return 'This browser cannot read the position. Type the coordinates.';
  }
}

/** Format decimal degrees with at most 6 fractional digits, without trailing zeros. */
export function formatCoord(deg: number): string {
  if (!Number.isFinite(deg)) return '';
  const fixed = deg.toFixed(6).replace(/\.?0+$/, '');
  return fixed === '-0' ? '0' : fixed;
}
