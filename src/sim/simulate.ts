/**
 * simulateChannel: production encoder -> channel model -> production decoders.
 * Shared by the test suite and the MCP server.
 */
import { frameBits } from '../core/bits.ts';
import { packHeaderBody, type Alert, type RejectReason } from '../core/frame.ts';
import {
  BODY_BYTES,
  MARK_HZ,
  PREAMBLE_BITS,
  SPACE_HZ,
  SPEEDS,
  SPEED_IDS,
  type HeaderFields,
  type SpeedId,
} from '../core/generated/protocol.ts';
import { renderTransmission, samplesPerSymbol, symbolStart } from '../core/modem/encoder.ts';
import { StreamDecoder, type FrameEvent } from '../core/modem/decoder.ts';
import { goertzelPower } from '../core/modem/goertzel.ts';
import { applyChannel } from './channel.ts';

export const SIM_CHUNK = 2048;

export interface SimInput {
  header: HeaderFields;
  /** Noise RMS / signal RMS. */
  noiseLevel: number;
  /** 0-1. */
  distortion: number;
  speed?: SpeedId;
  /** Sender clock offset in parts per million. */
  driftPpm?: number;
  seed?: number;
  sampleRate?: number;
  copies?: number;
  amplitude?: number;
  /** Decoder timing tracking (default true). */
  tracking?: boolean;
  /** Send this body instead of packing the header (for corrupted-CRC tests). */
  bodyOverride?: Uint8Array;
}

export interface SimResult {
  success: boolean;
  crcValid: boolean;
  bitErrorRate: number;
  bitErrors: number;
  bitsCompared: number;
  /** Effective wideband SNR in dB, or null with no noise. */
  snrDb: number | null;
  decoded: Alert | null;
  decodedHeader: HeaderFields | null;
  /** Frames the decoders read (valid or rejected). */
  framesDetected: number;
  validFrames: number;
  rejected: Record<RejectReason, number>;
  durationSec: number;
  events: FrameEvent[];
}

function sameHeader(a: HeaderFields, b: HeaderFields): boolean {
  return (
    a.version === b.version &&
    a.alertType === b.alertType &&
    a.headcount === b.headcount &&
    a.location === b.location &&
    a.messageId === b.messageId &&
    a.hopCount === b.hopCount
  );
}

/** Run samples through both speed decoders in fixed-size chunks, as the browser does. */
export function decodeSamples(
  samples: Float32Array,
  sampleRate: number,
  opts: { tracking?: boolean; speeds?: readonly SpeedId[] } = {},
): { events: FrameEvent[]; decoders: StreamDecoder[] } {
  const decoders = (opts.speeds ?? SPEED_IDS).map(
    (speed) => new StreamDecoder({ sampleRate, speed, tracking: opts.tracking ?? true }),
  );
  const events: FrameEvent[] = [];
  for (let i = 0; i < samples.length; i += SIM_CHUNK) {
    const chunk = samples.subarray(i, Math.min(samples.length, i + SIM_CHUNK));
    for (const d of decoders) events.push(...d.push(chunk));
  }
  return { events, decoders };
}

export function simulateChannel(input: SimInput): SimResult {
  const fs = input.sampleRate ?? 48000;
  const speed = input.speed ?? 'slow';
  const symbolMs = SPEEDS[speed].symbolMs;
  const seed = input.seed ?? 1;
  const driftPpm = input.driftPpm ?? 0;
  const copies = input.copies ?? 1;

  const body = input.bodyOverride ?? packHeaderBody(input.header);
  if (body.length !== BODY_BYTES) throw new RangeError(`body must be ${BODY_BYTES} bytes`);

  // Clock offset: render at the sender's (wrong) rate, play back as fs.
  const txRate = fs * (1 + driftPpm * 1e-6);
  const tx = renderTransmission(body, { sampleRate: txRate, symbolMs, copies, amplitude: input.amplitude });
  const ranges = tx.copyStarts.map((s, i) => [s, s + (tx.copyLengths[i] as number)] as const);
  const ch = applyChannel(tx.samples, {
    sampleRate: fs,
    noiseLevel: input.noiseLevel,
    distortion: input.distortion,
    seed,
    activeRanges: ranges,
  });

  const { events, decoders } = decodeSamples(ch.samples, fs, { tracking: input.tracking });

  // Oracle-timing BER over the sync word and body of the first copy.
  const bits = frameBits(body);
  const sps = samplesPerSymbol(txRate, symbolMs);
  const first = PREAMBLE_BITS.length;
  let bitErrors = 0;
  const base = ch.padSamples + (tx.copyStarts[0] as number);
  for (let i = first; i < bits.length; i++) {
    const s = base + symbolStart(i, sps);
    const len = base + symbolStart(i + 1, sps) - s;
    const pm = goertzelPower(ch.samples, s, len, MARK_HZ, fs);
    const psp = goertzelPower(ch.samples, s, len, SPACE_HZ, fs);
    const bit = pm > psp ? 1 : 0;
    const want = (bits[i] as number) === 1 ? 1 : 0;
    if (bit !== want) bitErrors++;
  }
  const bitsCompared = bits.length - first;

  const valid = events.find((e) => e.result.ok && sameHeader(e.result.header, input.header));
  const anyValid = events.find((e) => e.result.ok);
  const rejected: Record<RejectReason, number> = { crc: 0, version: 0, field: 0 };
  let validFrames = 0;
  for (const d of decoders) {
    const m = d.metrics();
    validFrames += m.valid;
    rejected.crc += m.rejected.crc;
    rejected.version += m.rejected.version;
    rejected.field += m.rejected.field;
  }
  const hit = valid ?? anyValid;

  return {
    success: valid !== undefined,
    crcValid: hit !== undefined,
    bitErrorRate: bitErrors / bitsCompared,
    bitErrors,
    bitsCompared,
    snrDb: input.noiseLevel > 0 ? -20 * Math.log10(input.noiseLevel) : null,
    decoded: hit && hit.result.ok ? hit.result.alert : null,
    decodedHeader: hit && hit.result.ok ? hit.result.header : null,
    framesDetected: events.length,
    validFrames,
    rejected,
    durationSec: ch.samples.length / fs,
    events,
  };
}

/** Convert a wideband SNR in dB to the simulator's noise level. */
export function noiseLevelForSnr(snrDb: number): number {
  return 10 ** (-snrDb / 20);
}
