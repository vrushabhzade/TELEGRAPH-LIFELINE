/**
 * Codec "location-v1": a 32-bit location code that is either a place-list entry
 * or a coarse lat/lon grid cell. Bit widths and grid step come from protocol.md.
 */
import { LOCATION, PLACE_LISTS } from './generated/protocol.ts';

export type Location =
  | { kind: 'none' }
  | { kind: 'place'; listId: number; index: number }
  | { kind: 'grid'; latIndex: number; lonIndex: number };

const { kindBit, place, grid } = LOCATION;
const KIND_GRID = 2 ** kindBit;
const INDEX_MOD = 2 ** place.indexBits;
const LIST_MOD = 2 ** place.listIdBits;
const LON_MOD_BITS = 2 ** grid.lonBits;
const LAT_MOD = 2 ** grid.latBits;

export const NO_LOCATION: Location = { kind: 'none' };

/** Encode a location as its unsigned 32-bit code. Throws RangeError for invalid input. */
export function encodeLocation(loc: Location): number {
  switch (loc.kind) {
    case 'none':
      return 0;
    case 'place': {
      if (!Number.isInteger(loc.listId) || loc.listId < 1 || loc.listId >= LIST_MOD) {
        throw new RangeError(`place list ID must be 1-${LIST_MOD - 1}`);
      }
      if (!Number.isInteger(loc.index) || loc.index < 1 || loc.index >= INDEX_MOD) {
        throw new RangeError(`place index must be 1-${INDEX_MOD - 1}`);
      }
      return loc.listId * INDEX_MOD + loc.index;
    }
    case 'grid': {
      if (!Number.isInteger(loc.latIndex) || loc.latIndex < 0 || loc.latIndex > grid.latMaxIndex) {
        throw new RangeError(`latIndex must be 0-${grid.latMaxIndex}`);
      }
      if (!Number.isInteger(loc.lonIndex) || loc.lonIndex < 0 || loc.lonIndex >= grid.lonModulo) {
        throw new RangeError(`lonIndex must be 0-${grid.lonModulo - 1}`);
      }
      return KIND_GRID + loc.latIndex * LON_MOD_BITS + loc.lonIndex;
    }
  }
}

/** Decode a 32-bit location code. Returns null if the code is invalid for its variant. */
export function decodeLocation(code: number): Location | null {
  if (!Number.isInteger(code) || code < 0 || code >= 2 * KIND_GRID) return null;
  if (code >= KIND_GRID) {
    const rest = code - KIND_GRID;
    const latIndex = Math.floor(rest / LON_MOD_BITS) % LAT_MOD;
    const lonIndex = rest % LON_MOD_BITS;
    if (latIndex > grid.latMaxIndex || lonIndex >= grid.lonModulo) return null;
    return { kind: 'grid', latIndex, lonIndex };
  }
  const reserved = Math.floor(code / (LIST_MOD * INDEX_MOD));
  if (reserved !== 0) return null;
  const listId = Math.floor(code / INDEX_MOD) % LIST_MOD;
  const index = code % INDEX_MOD;
  if (listId === 0) return index === 0 ? NO_LOCATION : null;
  if (index === 0) return null;
  return { kind: 'place', listId, index };
}

/**
 * Round coordinates to the protocol grid. Latitude must be -90..90 and longitude
 * -180..180. Longitude 180 wraps to -180.
 */
export function gridFromLatLon(lat: number, lon: number): Location & { kind: 'grid' } {
  if (!Number.isFinite(lat) || lat < -grid.latOffsetDeg || lat > grid.latOffsetDeg) {
    throw new RangeError(`latitude must be between -${grid.latOffsetDeg} and ${grid.latOffsetDeg}`);
  }
  if (!Number.isFinite(lon) || lon < -grid.lonOffsetDeg || lon > grid.lonOffsetDeg) {
    throw new RangeError(`longitude must be between -${grid.lonOffsetDeg} and ${grid.lonOffsetDeg}`);
  }
  // toFixed removes float noise such as 10234.499999999998 before rounding half up.
  const latIndex = Math.round(Number(((lat + grid.latOffsetDeg) * grid.stepsPerDeg).toFixed(6)));
  const lonIndex = Math.round(Number(((lon + grid.lonOffsetDeg) * grid.stepsPerDeg).toFixed(6))) % grid.lonModulo;
  return { kind: 'grid', latIndex, lonIndex };
}

export function gridToLatLon(loc: { latIndex: number; lonIndex: number }): { lat: number; lon: number } {
  const lat = Number((loc.latIndex / grid.stepsPerDeg - grid.latOffsetDeg).toFixed(2));
  const lon = Number((loc.lonIndex / grid.stepsPerDeg - grid.lonOffsetDeg).toFixed(2));
  return { lat, lon };
}

/** Name of a place from the built-in lists, or null if the list or index is unknown. */
export function placeName(listId: number, index: number): string | null {
  return PLACE_LISTS[listId]?.[index - 1] ?? null;
}

export function describeLocation(loc: Location): string {
  switch (loc.kind) {
    case 'none':
      return 'No location';
    case 'place':
      return placeName(loc.listId, loc.index) ?? `Place #${loc.index} (list ${loc.listId})`;
    case 'grid': {
      const { lat, lon } = gridToLatLon(loc);
      return `${lat.toFixed(2)}, ${lon.toFixed(2)} (about 1 km grid)`;
    }
  }
}
