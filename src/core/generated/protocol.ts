// GENERATED FROM protocol.md. DO NOT EDIT.
// Regenerate with `npm run gen:protocol`. `npm run gen:check` fails if this file is stale.
// Source block SHA-256: 36ea13e376202bac17f468a475b32dc350f4b754b315098e8d1654a415b55548

export const PROTOCOL_VERSION = 1;
export const SPEC_SHA256 = "36ea13e376202bac17f468a475b32dc350f4b754b315098e8d1654a415b55548";

// ---- Modulation ----
export const MARK_HZ = 1200;
export const SPACE_HZ = 2200;
/** Bit value carried by the mark tone. */
export const MARK_BIT = 1;
export const RAMP_MS = 5;
export const PHASE_CONTINUOUS = true;

// ---- Speed profiles ----
export type SpeedId = "slow" | "slower";
export interface SpeedProfile {
  readonly id: SpeedId;
  readonly symbolMs: number;
  readonly label: string;
}
export const SPEEDS: Readonly<Record<SpeedId, SpeedProfile>> = {
  slow: { id: "slow", symbolMs: 25, label: "Slow" },
  slower: { id: "slower", symbolMs: 50, label: "Slower" },
};
export const SPEED_IDS: readonly SpeedId[] = ["slow", "slower"];
export const DEFAULT_SPEED: SpeedId = "slow";

// ---- Frame ----
export const PREAMBLE_BITS: readonly number[] = [1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0];
export const SYNC_WORD = 0x2DD4;
export const SYNC_BITS: readonly number[] = [0, 0, 1, 0, 1, 1, 0, 1, 1, 1, 0, 1, 0, 1, 0, 0];
/** Detection pattern: last 8 preamble bits followed by the sync word. */
export const SYNC_PATTERN_BITS: readonly number[] = [1, 0, 1, 0, 1, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0, 1, 1, 1, 0, 1, 0, 1, 0, 0];
export const SYNC_MAX_BIT_ERRORS = 1;
export const HEADER_BYTES = 8;
export const CRC_BYTES = 2;
export const BODY_BYTES = 10;
export const MAX_BODY_BYTES = 16;
/** Symbols per copy: preamble + sync + body. */
export const FRAME_SYMBOLS = 112;

// ---- Header fields ----
export interface HeaderFields {
  version: number;
  alertType: number;
  headcount: number;
  location: number;
  messageId: number;
  hopCount: number;
}
export interface FieldLayout {
  readonly name: keyof HeaderFields;
  readonly bits: number;
  /** Bit offset from the MSB of header byte 0. */
  readonly offset: number;
  readonly min: number;
  readonly max: number;
}
export const HEADER_LAYOUT: readonly FieldLayout[] = [
  { name: "version", bits: 8, offset: 0, min: 1, max: 1 },
  { name: "alertType", bits: 3, offset: 8, min: 0, max: 7 },
  { name: "headcount", bits: 5, offset: 11, min: 0, max: 31 },
  { name: "location", bits: 32, offset: 16, min: 0, max: 4294967295 },
  { name: "messageId", bits: 8, offset: 48, min: 0, max: 255 },
  { name: "hopCount", bits: 8, offset: 56, min: 0, max: 255 },
];
export const VERSION_BITS = 8;
export const ALERT_TYPE_BITS = 3;
export const HEADCOUNT_BITS = 5;
export const LOCATION_BITS = 32;
export const MESSAGE_ID_BITS = 8;
export const HOP_COUNT_BITS = 8;

function checkFits(name: string, value: number, bits: number): void {
  if (!Number.isInteger(value) || value < 0 || value >= 2 ** bits) {
    throw new RangeError(`${name} must be an integer 0-${2 ** bits - 1} (got ${value})`);
  }
}

/** Pack header fields into bytes. Checks only that each value fits its bit width. */
export function packHeader(f: HeaderFields): Uint8Array {
  checkFits("version", f.version, 8);
  checkFits("alertType", f.alertType, 3);
  checkFits("headcount", f.headcount, 5);
  checkFits("location", f.location, 32);
  checkFits("messageId", f.messageId, 8);
  checkFits("hopCount", f.hopCount, 8);
  const out = new Uint8Array(8);
  out[0] = (f.version & 0xFF);
  out[1] = ((f.alertType & 0x07) << 5) | (f.headcount & 0x1F);
  out[2] = ((f.location >>> 24) & 0xFF);
  out[3] = ((f.location >>> 16) & 0xFF);
  out[4] = ((f.location >>> 8) & 0xFF);
  out[5] = (f.location & 0xFF);
  out[6] = (f.messageId & 0xFF);
  out[7] = (f.hopCount & 0xFF);
  return out;
}

/** Unpack header bytes into fields. Does not validate field meanings. */
export function unpackHeader(bytes: ArrayLike<number>): HeaderFields {
  if (bytes.length < 8) throw new RangeError('header needs 8 bytes');
  return {
    version: bytes[0]!,
    alertType: ((bytes[1]! >>> 5) & 0x07),
    headcount: (bytes[1]! & 0x1F),
    location: bytes[2]! * 0x1000000 + bytes[3]! * 0x10000 + bytes[4]! * 0x100 + bytes[5]!,
    messageId: bytes[6]!,
    hopCount: bytes[7]!,
  };
}

// ---- CRC ----
export const CRC_PARAMS = {
  name: "CRC-16/CCITT-FALSE",
  width: 16,
  poly: 0x1021,
  init: 0xFFFF,
  refIn: false,
  refOut: false,
  xorOut: 0x0000,
  check: 0x29B1,
} as const;
export const CRC_TABLE: readonly number[] = [
  0x0000, 0x1021, 0x2042, 0x3063, 0x4084, 0x50A5, 0x60C6, 0x70E7,
  0x8108, 0x9129, 0xA14A, 0xB16B, 0xC18C, 0xD1AD, 0xE1CE, 0xF1EF,
  0x1231, 0x0210, 0x3273, 0x2252, 0x52B5, 0x4294, 0x72F7, 0x62D6,
  0x9339, 0x8318, 0xB37B, 0xA35A, 0xD3BD, 0xC39C, 0xF3FF, 0xE3DE,
  0x2462, 0x3443, 0x0420, 0x1401, 0x64E6, 0x74C7, 0x44A4, 0x5485,
  0xA56A, 0xB54B, 0x8528, 0x9509, 0xE5EE, 0xF5CF, 0xC5AC, 0xD58D,
  0x3653, 0x2672, 0x1611, 0x0630, 0x76D7, 0x66F6, 0x5695, 0x46B4,
  0xB75B, 0xA77A, 0x9719, 0x8738, 0xF7DF, 0xE7FE, 0xD79D, 0xC7BC,
  0x48C4, 0x58E5, 0x6886, 0x78A7, 0x0840, 0x1861, 0x2802, 0x3823,
  0xC9CC, 0xD9ED, 0xE98E, 0xF9AF, 0x8948, 0x9969, 0xA90A, 0xB92B,
  0x5AF5, 0x4AD4, 0x7AB7, 0x6A96, 0x1A71, 0x0A50, 0x3A33, 0x2A12,
  0xDBFD, 0xCBDC, 0xFBBF, 0xEB9E, 0x9B79, 0x8B58, 0xBB3B, 0xAB1A,
  0x6CA6, 0x7C87, 0x4CE4, 0x5CC5, 0x2C22, 0x3C03, 0x0C60, 0x1C41,
  0xEDAE, 0xFD8F, 0xCDEC, 0xDDCD, 0xAD2A, 0xBD0B, 0x8D68, 0x9D49,
  0x7E97, 0x6EB6, 0x5ED5, 0x4EF4, 0x3E13, 0x2E32, 0x1E51, 0x0E70,
  0xFF9F, 0xEFBE, 0xDFDD, 0xCFFC, 0xBF1B, 0xAF3A, 0x9F59, 0x8F78,
  0x9188, 0x81A9, 0xB1CA, 0xA1EB, 0xD10C, 0xC12D, 0xF14E, 0xE16F,
  0x1080, 0x00A1, 0x30C2, 0x20E3, 0x5004, 0x4025, 0x7046, 0x6067,
  0x83B9, 0x9398, 0xA3FB, 0xB3DA, 0xC33D, 0xD31C, 0xE37F, 0xF35E,
  0x02B1, 0x1290, 0x22F3, 0x32D2, 0x4235, 0x5214, 0x6277, 0x7256,
  0xB5EA, 0xA5CB, 0x95A8, 0x8589, 0xF56E, 0xE54F, 0xD52C, 0xC50D,
  0x34E2, 0x24C3, 0x14A0, 0x0481, 0x7466, 0x6447, 0x5424, 0x4405,
  0xA7DB, 0xB7FA, 0x8799, 0x97B8, 0xE75F, 0xF77E, 0xC71D, 0xD73C,
  0x26D3, 0x36F2, 0x0691, 0x16B0, 0x6657, 0x7676, 0x4615, 0x5634,
  0xD94C, 0xC96D, 0xF90E, 0xE92F, 0x99C8, 0x89E9, 0xB98A, 0xA9AB,
  0x5844, 0x4865, 0x7806, 0x6827, 0x18C0, 0x08E1, 0x3882, 0x28A3,
  0xCB7D, 0xDB5C, 0xEB3F, 0xFB1E, 0x8BF9, 0x9BD8, 0xABBB, 0xBB9A,
  0x4A75, 0x5A54, 0x6A37, 0x7A16, 0x0AF1, 0x1AD0, 0x2AB3, 0x3A92,
  0xFD2E, 0xED0F, 0xDD6C, 0xCD4D, 0xBDAA, 0xAD8B, 0x9DE8, 0x8DC9,
  0x7C26, 0x6C07, 0x5C64, 0x4C45, 0x3CA2, 0x2C83, 0x1CE0, 0x0CC1,
  0xEF1F, 0xFF3E, 0xCF5D, 0xDF7C, 0xAF9B, 0xBFBA, 0x8FD9, 0x9FF8,
  0x6E17, 0x7E36, 0x4E55, 0x5E74, 0x2E93, 0x3EB2, 0x0ED1, 0x1EF0,
];

// ---- Enum AlertType ----
export const AlertType = {
  NEED_WATER: 1,
  NEED_MEDICAL: 2,
  TRAPPED: 3,
  SAFE: 4,
  ROAD_BLOCKED: 5,
} as const;
export type AlertType = (typeof AlertType)[keyof typeof AlertType];
export type AlertTypeId = keyof typeof AlertType;
export interface AlertTypeInfo {
  readonly code: AlertType;
  readonly id: AlertTypeId;
  readonly label: string;
}
export const ALERT_TYPE_LIST: readonly AlertTypeInfo[] = [
  { code: 1, id: "NEED_WATER", label: "Need water" },
  { code: 2, id: "NEED_MEDICAL", label: "Need medical help" },
  { code: 3, id: "TRAPPED", label: "Trapped" },
  { code: 4, id: "SAFE", label: "Safe" },
  { code: 5, id: "ROAD_BLOCKED", label: "Road blocked" },
];
export function isAlertType(code: number): code is AlertType {
  return code === 1 || code === 2 || code === 3 || code === 4 || code === 5;
}

// ---- Location (codec location-v1) ----
export const LOCATION = {
  codec: "location-v1",
  kindBit: 31,
  place: { reservedBits: 7, listIdBits: 8, indexBits: 16 },
  grid: {
    stepDeg: 0.01,
    stepsPerDeg: 100,
    latBits: 15,
    lonBits: 16,
    latOffsetDeg: 90,
    lonOffsetDeg: 180,
    latMaxIndex: 18000,
    lonModulo: 36000,
  },
} as const;
/** Built-in place lists. Array position 0 is index 1. */
export const PLACE_LISTS: Readonly<Record<number, readonly string[]>> = {
  1: [
    "Main entrance",
    "Shelter A",
    "Shelter B",
    "Medical tent",
    "Water point",
    "School",
    "Market",
    "Bridge",
    "North road",
    "South road",
    "East road",
    "West road",
  ],
};
export const DEFAULT_PLACE_LIST_ID = 1;

// ---- Retransmission, dedup, relay ----
export const RETRANSMIT_COPIES = 3;
export const RETRANSMIT_GAP_SYMBOLS = 10;
export const DEDUP_WINDOW_SEC = 600;
export const RELAY_MAX_HOPS = 3;

// ---- Worked examples (test fixtures) ----
export interface ProtocolExample {
  readonly name: string;
  readonly fields: HeaderFields;
  readonly bodyHex: string;
}
export const EXAMPLES: readonly ProtocolExample[] = [
  {
    name: "Need medical help, 3 people, Shelter A",
    fields: { version: 1, alertType: 2, headcount: 3, location: 0x00010002, messageId: 90, hopCount: 0 },
    bodyHex: "0143000100025A0056C6",
  },
  {
    name: "Safe, grid 12.35 -45.68, relayed once",
    fields: { version: 1, alertType: 4, headcount: 0, location: 0xA7FB3478, messageId: 195, hopCount: 1 },
    bodyHex: "0180A7FB3478C301E343",
  },
];
