/**
 * simulate_channel MCP tool: input schema, payload conversion, and handler.
 * Runs the production encoder and decoders through the channel model in src/sim.
 */
import { z } from 'zod';
import { fromHex } from '../src/core/bits.ts';
import type { Alert } from '../src/core/frame.ts';
import {
  ALERT_TYPE_LIST,
  AlertType,
  DEFAULT_PLACE_LIST_ID,
  HEADER_BYTES,
  PLACE_LISTS,
  PROTOCOL_VERSION,
  SPEED_IDS,
  unpackHeader,
  type AlertTypeId,
  type HeaderFields,
  type SpeedId,
} from '../src/core/generated/protocol.ts';
import { describeLocation, encodeLocation, gridFromLatLon, gridToLatLon, type Location } from '../src/core/location.ts';
import { simulateChannel, type SimResult } from '../src/sim/simulate.ts';

const ALERT_IDS = ALERT_TYPE_LIST.map((a) => a.id) as [AlertTypeId, ...AlertTypeId[]];
const placeCount = (PLACE_LISTS[DEFAULT_PLACE_LIST_ID] ?? []).length;

const locationSchema = z.union([
  z.literal('none'),
  z.object({
    place: z.number().int().min(1, `location.place must be 1-${placeCount}`).max(placeCount, `location.place must be 1-${placeCount}`),
  }),
  z.object({
    lat: z.number().min(-90, 'location.lat must be between -90 and 90').max(90, 'location.lat must be between -90 and 90'),
    lon: z.number().min(-180, 'location.lon must be between -180 and 180').max(180, 'location.lon must be between -180 and 180'),
  }),
]);

const fieldsSchema = z.object({
  alert_type: z.enum(ALERT_IDS, { message: `payload.alert_type must be one of ${ALERT_IDS.join(', ')}` }),
  headcount: z.number().int().min(0, 'payload.headcount must be 0-31').max(31, 'payload.headcount must be 0-31'),
  location: locationSchema,
  message_id: z.number().int().min(0, 'payload.message_id must be 0-255').max(255, 'payload.message_id must be 0-255').optional(),
  hop_count: z.number().int().min(0, 'payload.hop_count must be 0-255').max(255, 'payload.hop_count must be 0-255').optional(),
});

const hexSchema = z
  .string()
  .regex(/^[0-9a-fA-F]{16}$/, `payload hex must be exactly ${HEADER_BYTES * 2} hex characters (the ${HEADER_BYTES} header bytes, without CRC)`);

export const simulateInputShape = {
  payload: z
    .union([fieldsSchema, hexSchema])
    .describe(
      `Alert fields {alert_type, headcount, location, message_id?, hop_count?} or the ${HEADER_BYTES} header bytes as a 16-character hex string. location is "none", {place: 1-${placeCount}}, or {lat, lon}.`,
    ),
  noise_level: z
    .number()
    .min(0, 'noise_level must be between 0 and 100')
    .max(100, 'noise_level must be between 0 and 100')
    .describe('Noise RMS divided by signal RMS. 0 = no noise, 1 = 0 dB wideband SNR, 3.16 = -10 dB.'),
  distortion: z
    .number()
    .min(0, 'distortion must be between 0 and 1')
    .max(1, 'distortion must be between 0 and 1')
    .describe('0-1. Above 0 adds a 300 Hz-4 kHz band limit, an echo of gain 0.4 x distortion at 12 ms, and soft clipping.'),
  speed: z.enum(SPEED_IDS as [SpeedId, ...SpeedId[]]).optional().describe('Speed profile (default "slow").'),
  drift_ppm: z
    .number()
    .min(-20000, 'drift_ppm must be between -20000 and 20000')
    .max(20000, 'drift_ppm must be between -20000 and 20000')
    .optional()
    .describe('Sender sample clock offset in parts per million (default 0).'),
  seed: z.number().int('seed must be an integer').optional().describe('Random seed for noise (default 1).'),
  sample_rate: z
    .union([z.literal(44100), z.literal(48000)], { message: 'sample_rate must be 44100 or 48000' })
    .optional()
    .describe('Sample rate in Hz (default 48000).'),
};

export const simulateInputSchema = z.object(simulateInputShape);
export type SimulateInput = z.infer<typeof simulateInputSchema>;

function toLocation(loc: z.infer<typeof locationSchema>): Location {
  if (loc === 'none') return { kind: 'none' };
  if ('place' in loc) return { kind: 'place', listId: DEFAULT_PLACE_LIST_ID, index: loc.place };
  return gridFromLatLon(loc.lat, loc.lon);
}

export function payloadToHeader(payload: SimulateInput['payload']): HeaderFields {
  if (typeof payload === 'string') return unpackHeader(fromHex(payload));
  return {
    version: PROTOCOL_VERSION,
    alertType: AlertType[payload.alert_type],
    headcount: payload.headcount,
    location: encodeLocation(toLocation(payload.location)),
    messageId: payload.message_id ?? 0,
    hopCount: payload.hop_count ?? 0,
  };
}

function describeAlert(a: Alert) {
  const loc = a.location;
  const location =
    loc.kind === 'none'
      ? 'none'
      : loc.kind === 'place'
        ? { place: loc.index, list: loc.listId, name: describeLocation(loc) }
        : gridToLatLon(loc);
  return {
    alert_type: ALERT_TYPE_LIST.find((t) => t.code === a.alertType)?.id ?? a.alertType,
    headcount: a.headcount,
    location,
    message_id: a.messageId,
    hop_count: a.hopCount,
  };
}

export interface SimulateOutput {
  success: boolean;
  crc_valid: boolean;
  bit_error_rate: number;
  bit_errors: number;
  bits_compared: number;
  snr_db: number | null;
  decoded: ReturnType<typeof describeAlert> | null;
  frames_detected: number;
  rejected: SimResult['rejected'];
  duration_s: number;
}

export function runSimulate(input: SimulateInput): SimulateOutput {
  const header = payloadToHeader(input.payload);
  const r = simulateChannel({
    header,
    noiseLevel: input.noise_level,
    distortion: input.distortion,
    speed: input.speed ?? 'slow',
    driftPpm: input.drift_ppm ?? 0,
    seed: input.seed ?? 1,
    sampleRate: input.sample_rate ?? 48000,
  });
  return {
    success: r.success,
    crc_valid: r.crcValid,
    bit_error_rate: r.bitErrorRate,
    bit_errors: r.bitErrors,
    bits_compared: r.bitsCompared,
    snr_db: r.snrDb === null ? null : Number(r.snrDb.toFixed(2)),
    decoded: r.decoded ? describeAlert(r.decoded) : null,
    frames_detected: r.framesDetected,
    rejected: r.rejected,
    duration_s: Number(r.durationSec.toFixed(3)),
  };
}

export const SIMULATE_DESCRIPTION =
  'Encode a Telegraph Lifeline alert with the production BFSK encoder, pass it through a simulated acoustic channel ' +
  '(noise, band limit, echo, clipping, clock drift), decode it with the production decoders, and report success, ' +
  'CRC validity, and bit-error rate. Deterministic for a given seed. White-noise simulation only: real rooms are worse.';
