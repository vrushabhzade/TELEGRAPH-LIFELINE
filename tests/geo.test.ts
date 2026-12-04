import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  formatCoord,
  geoErrorMessage,
  geolocationAvailable,
  getCurrentPosition,
  type GeoFailure,
} from '../src/app/geo.ts';
import { parseCoordinate } from '../src/core/compose.ts';
import { Prng } from '../src/sim/prng.ts';

const ITERATIONS = 200;

// Exact strings from requirements.md, Requirement 8, criteria 8, 9 and 10.
const EXPECTED: Record<'denied' | 'unavailable' | 'timeout', string> = {
  denied: 'Location permission is off. Allow it in browser settings or type the coordinates.',
  unavailable: 'Position unavailable. Move near a window or type the coordinates.',
  timeout: 'Getting a position took too long. Try again or type the coordinates.',
};

const KINDS: readonly GeoFailure['kind'][] = ['denied', 'unavailable', 'timeout', 'unsupported'];

// Feature: ui-ux-refresh, Property 10: Geolocation error mapping is total
// **Validates: Requirements 8.8, 8.9, 8.10, 8.11**
describe('Property 10: geolocation error mapping is total', () => {
  it('maps the three requirement failures to their exact messages', () => {
    expect(geoErrorMessage({ kind: 'denied' })).toBe(EXPECTED.denied);
    expect(geoErrorMessage({ kind: 'unavailable' })).toBe(EXPECTED.unavailable);
    expect(geoErrorMessage({ kind: 'timeout' })).toBe(EXPECTED.timeout);
  });

  it('gives unsupported a non-empty message distinct from the other three', () => {
    const msg = geoErrorMessage({ kind: 'unsupported' });
    expect(typeof msg).toBe('string');
    expect(msg.trim().length).toBeGreaterThan(0);
    expect(Object.values(EXPECTED)).not.toContain(msg);
  });

  it('returns the fixed non-empty message for any GeoFailure, independent of call order', () => {
    const prng = new Prng(0x9e0_0010);
    const seen = new Map<GeoFailure['kind'], string>();
    for (let i = 0; i < ITERATIONS; i++) {
      const kind = KINDS[prng.int(KINDS.length)]!;
      // Fresh object each time: the mapping must depend only on `kind`.
      const msg = geoErrorMessage({ kind } as GeoFailure);
      expect(typeof msg).toBe('string');
      expect(msg.trim().length).toBeGreaterThan(0);
      if (kind !== 'unsupported') expect(msg).toBe(EXPECTED[kind]);
      const prev = seen.get(kind);
      if (prev !== undefined) expect(msg).toBe(prev);
      seen.set(kind, msg);
    }
    // Every kind was drawn at least once, so totality was exercised over the whole domain.
    expect(new Set(seen.keys())).toEqual(new Set(KINDS));
  });
});

// At most six fractional digits, no trailing zeros, no bare "-0".
const COORD_RE = /^-?\d+(\.\d{0,5}[1-9])?$/;
const MAX_ROUNDING_ERROR = 5e-7;

type CoordKind = 'lat' | 'lon';
const LIMIT: Record<CoordKind, number> = { lat: 90, lon: 180 };

// Endpoints, zero, and values that toFixed(6) would print as "-0.000000" or near it.
const EDGE_VALUES = [0, -0, 1e-9, -1e-9, -4e-7, 4e-7, -6e-7, 6e-7, 0.1, -0.1, 1, -1];

/** Draw a value in [-limit, limit]: full precision, rounded to 0-6 decimals, or an edge value. */
function drawCoord(prng: Prng, limit: number): number {
  const mode = prng.int(4);
  if (mode === 0) {
    const edges = [...EDGE_VALUES, limit, -limit];
    return edges[prng.int(edges.length)]!;
  }
  const raw = -limit + prng.next() * 2 * limit;
  if (mode === 1) {
    const scale = 10 ** prng.int(7);
    return Math.min(limit, Math.max(-limit, Math.round(raw * scale) / scale));
  }
  return raw;
}

function checkCoord(x: number, kind: CoordKind): void {
  const s = formatCoord(x);
  expect(s, `formatCoord(${x})`).toMatch(COORD_RE);
  const fraction = s.split('.')[1] ?? '';
  expect(fraction.length).toBeLessThanOrEqual(6);
  const n = Number(s);
  expect(Math.abs(n - x), `formatCoord(${x}) = ${s}`).toBeLessThanOrEqual(MAX_ROUNDING_ERROR);
  // GPS output must pass the Coordinates form's own validation.
  const parsed = parseCoordinate(s, kind);
  expect(parsed, `parseCoordinate(${JSON.stringify(s)}, '${kind}')`).toEqual({ value: n });
}

// Feature: ui-ux-refresh, Property 11: GPS coordinate formatting keeps at most six decimals
// **Validates: Requirements 8.6**
describe('Property 11: GPS coordinate formatting keeps at most six decimals', () => {
  it('formats fixed examples as expected', () => {
    expect(formatCoord(12.3456789)).toBe('12.345679');
    expect(formatCoord(-45.5)).toBe('-45.5');
    expect(formatCoord(90)).toBe('90');
    expect(formatCoord(-180)).toBe('-180');
    expect(formatCoord(-1e-9)).toBe('0');
    expect(formatCoord(Number.NaN)).toBe('');
    expect(formatCoord(Number.POSITIVE_INFINITY)).toBe('');
  });

  it('keeps <=6 decimals, stays within 5e-7, and is accepted by parseCoordinate for any lat/lon', () => {
    const prng = new Prng(0x9e0_0011);
    for (let i = 0; i < ITERATIONS; i++) {
      checkCoord(drawCoord(prng, LIMIT.lat), 'lat');
      checkCoord(drawCoord(prng, LIMIT.lon), 'lon');
    }
  });
});

// --- getCurrentPosition / geolocationAvailable with a stubbed browser API ---

interface FakePosition {
  coords: { latitude: number; longitude: number };
}
interface FakeCall {
  success: (pos: FakePosition) => void;
  error: (err: { code: number }) => void;
  options: unknown;
}

/** A stand-in for navigator.geolocation that records each call and lets the test answer it. */
function fakeGeolocation(): { api: { getCurrentPosition: (...args: unknown[]) => void }; calls: FakeCall[] } {
  const calls: FakeCall[] = [];
  const api = {
    getCurrentPosition: (success: unknown, error: unknown, options: unknown): void => {
      calls.push({ success, error, options } as FakeCall);
    },
  };
  return { api, calls };
}

type Settled = { state: 'pending' } | { state: 'resolved'; value: unknown } | { state: 'rejected'; reason: unknown };

/** Observe a promise's outcome without awaiting it, so the test can check "still pending". */
function track(p: Promise<unknown>): { readonly current: Settled; count: number } {
  const t = { current: { state: 'pending' } as Settled, count: 0 };
  p.then(
    (value) => {
      t.count++;
      t.current = { state: 'resolved', value };
    },
    (reason: unknown) => {
      t.count++;
      t.current = { state: 'rejected', reason };
    },
  );
  return t;
}

/** Install a secure context with a fake geolocation; returns the recorder. */
function installGeo(): FakeCall[] {
  const { api, calls } = fakeGeolocation();
  vi.stubGlobal('isSecureContext', true);
  vi.stubGlobal('navigator', { geolocation: api });
  return calls;
}

// Requirements 8.2, 8.3, 8.4, 8.5, 8.8, 8.9, 8.10
describe('getCurrentPosition and geolocationAvailable', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  describe('geolocationAvailable', () => {
    it('is true in a secure context with navigator.geolocation (Req 8.2)', () => {
      installGeo();
      expect(geolocationAvailable()).toBe(true);
    });

    it('is false when the context is not secure (Req 8.3)', () => {
      installGeo();
      vi.stubGlobal('isSecureContext', false);
      expect(geolocationAvailable()).toBe(false);
    });

    it('is false when isSecureContext is missing (Req 8.3)', () => {
      installGeo();
      vi.stubGlobal('isSecureContext', undefined);
      expect(geolocationAvailable()).toBe(false);
    });

    it('is false when navigator has no geolocation (Req 8.3)', () => {
      vi.stubGlobal('isSecureContext', true);
      vi.stubGlobal('navigator', {});
      expect(geolocationAvailable()).toBe(false);
    });

    it('is false when navigator itself is missing (Req 8.3)', () => {
      vi.stubGlobal('isSecureContext', true);
      vi.stubGlobal('navigator', undefined);
      expect(geolocationAvailable()).toBe(false);
    });
  });

  it('rejects with unsupported and never calls the API outside a secure context', async () => {
    const calls = installGeo();
    vi.stubGlobal('isSecureContext', false);
    await expect(getCurrentPosition()).rejects.toEqual({ kind: 'unsupported' });
    expect(calls).toHaveLength(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('rejects with unsupported when navigator.geolocation is missing', async () => {
    vi.stubGlobal('isSecureContext', true);
    vi.stubGlobal('navigator', {});
    await expect(getCurrentPosition()).rejects.toEqual({ kind: 'unsupported' });
  });

  it('makes exactly one request with enableHighAccuracy and a 20 s timeout by default', () => {
    const calls = installGeo();
    void getCurrentPosition().catch(() => undefined);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.options).toEqual({ enableHighAccuracy: true, timeout: 20000 });
  });

  it('resolves with exactly {lat, lon}, carries no failure, and clears the defensive timer', async () => {
    const calls = installGeo();
    const p = getCurrentPosition();
    expect(vi.getTimerCount()).toBe(1);
    calls[0]!.success({ coords: { latitude: 12.3456789, longitude: -45.6789 } });
    const result = await p;
    // A success has no `kind`, so there is no GeoFailure to map to an error message.
    expect(result).toStrictEqual({ lat: 12.3456789, lon: -45.6789 });
    expect(Object.keys(result).sort()).toEqual(['lat', 'lon']);
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([
    [1, 'denied', EXPECTED.denied],
    [2, 'unavailable', EXPECTED.unavailable],
    [3, 'timeout', EXPECTED.timeout],
  ] as const)('maps error code %i to %s and its message (Req 8.8-8.10)', async (code, kind, message) => {
    const calls = installGeo();
    const p = getCurrentPosition();
    calls[0]!.error({ code });
    const reason = await p.then(
      () => expect.unreachable('should reject'),
      (e: unknown) => e as GeoFailure,
    );
    expect(reason).toEqual({ kind });
    expect(geoErrorMessage(reason)).toBe(message);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('rejects with timeout after 20 s when the browser never calls back (Req 8.10)', async () => {
    installGeo();
    const t = track(getCurrentPosition());
    await vi.advanceTimersByTimeAsync(19999);
    expect(t.current.state).toBe('pending');
    await vi.advanceTimersByTimeAsync(1);
    expect(t.current).toEqual({ state: 'rejected', reason: { kind: 'timeout' } });
    expect(geoErrorMessage({ kind: 'timeout' })).toBe(EXPECTED.timeout);
  });

  it('settles once: a success after the defensive timeout does not change the result (Req 8.5)', async () => {
    const calls = installGeo();
    const t = track(getCurrentPosition());
    await vi.advanceTimersByTimeAsync(20000);
    calls[0]!.success({ coords: { latitude: 1, longitude: 2 } });
    calls[0]!.error({ code: 1 });
    await vi.advanceTimersByTimeAsync(0);
    expect(t.current).toEqual({ state: 'rejected', reason: { kind: 'timeout' } });
    expect(t.count).toBe(1);
  });

  it('settles once: callbacks and the timer after a success do not change the result', async () => {
    const calls = installGeo();
    const t = track(getCurrentPosition());
    calls[0]!.success({ coords: { latitude: 1, longitude: 2 } });
    calls[0]!.error({ code: 3 });
    await vi.advanceTimersByTimeAsync(30000);
    expect(t.current).toEqual({ state: 'resolved', value: { lat: 1, lon: 2 } });
    expect(t.count).toBe(1);
    expect(vi.getTimerCount()).toBe(0);
  });
});
