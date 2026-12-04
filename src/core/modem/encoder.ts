/**
 * BFSK encoder. Pure functions: bits in, Float32 samples out. No browser APIs,
 * so the same code feeds Web Audio playback, the channel simulator, and tests.
 */
import { frameBits } from '../bits.ts';
import {
  DEFAULT_SPEED,
  FRAME_SYMBOLS,
  MARK_BIT,
  MARK_HZ,
  RAMP_MS,
  RETRANSMIT_COPIES,
  RETRANSMIT_GAP_SYMBOLS,
  SPACE_HZ,
  SPEEDS,
} from '../generated/protocol.ts';

export const DEFAULT_AMPLITUDE = 0.5;
export const DEFAULT_SYMBOL_MS = SPEEDS[DEFAULT_SPEED].symbolMs;

export interface EncodeOptions {
  /** Output sample rate in Hz. Need not be an integer (the simulator uses this for clock drift). */
  sampleRate: number;
  /** Symbol duration in ms. Defaults to the Slow profile. */
  symbolMs?: number;
  /** Peak amplitude, 0-1. Defaults to 0.5. */
  amplitude?: number;
}

export function samplesPerSymbol(sampleRate: number, symbolMs: number): number {
  return (sampleRate * symbolMs) / 1000;
}

/** Index of the first sample of symbol i. Handles fractional samples per symbol. */
export function symbolStart(i: number, spsym: number): number {
  return Math.round(i * spsym);
}

export function toneFor(bit: number): number {
  return bit === MARK_BIT ? MARK_HZ : SPACE_HZ;
}

function clampAmplitude(a: number | undefined): number {
  const v = a ?? DEFAULT_AMPLITUDE;
  if (!Number.isFinite(v)) return DEFAULT_AMPLITUDE;
  return Math.min(1, Math.max(0, v));
}

/**
 * Modulate bits as one phase-continuous BFSK burst with raised-cosine fades
 * inside the first and last RAMP_MS.
 */
export function encodeBits(bits: ArrayLike<number>, opts: EncodeOptions): Float32Array<ArrayBuffer> {
  const fs = opts.sampleRate;
  const symbolMs = opts.symbolMs ?? DEFAULT_SYMBOL_MS;
  const amp = clampAmplitude(opts.amplitude);
  const sps = samplesPerSymbol(fs, symbolMs);
  const length = symbolStart(bits.length, sps);
  const out = new Float32Array(length);
  const twoPi = 2 * Math.PI;

  let phase = 0;
  for (let i = 0; i < bits.length; i++) {
    const step = (twoPi * toneFor(bits[i] as number)) / fs;
    const end = symbolStart(i + 1, sps);
    for (let n = symbolStart(i, sps); n < end; n++) {
      out[n] = amp * Math.sin(phase);
      phase += step;
      if (phase >= twoPi) phase -= twoPi;
    }
  }

  const ramp = Math.min(Math.round((RAMP_MS * fs) / 1000), Math.floor(length / 2));
  for (let n = 0; n < ramp; n++) {
    const g = 0.5 * (1 - Math.cos((Math.PI * n) / ramp));
    out[n] = (out[n] as number) * g;
    out[length - 1 - n] = (out[length - 1 - n] as number) * g;
  }
  return out;
}

/** One copy of a frame: preamble, sync, body. */
export function encodeCopy(body: ArrayLike<number>, opts: EncodeOptions): Float32Array<ArrayBuffer> {
  return encodeBits(frameBits(body), opts);
}

export interface Transmission {
  samples: Float32Array<ArrayBuffer>;
  sampleRate: number;
  symbolMs: number;
  copies: number;
  /** First sample of each copy. */
  copyStarts: number[];
  /** Length of each copy in samples. */
  copyLengths: number[];
}

/**
 * Full transmission: RETRANSMIT_COPIES identical copies separated by
 * RETRANSMIT_GAP_SYMBOLS of silence. Timing is laid out in symbols so the
 * total length is exact even when samples per symbol is fractional.
 */
export function renderTransmission(
  body: ArrayLike<number>,
  opts: EncodeOptions & { copies?: number },
): Transmission {
  const symbolMs = opts.symbolMs ?? DEFAULT_SYMBOL_MS;
  const copies = opts.copies ?? RETRANSMIT_COPIES;
  const sps = samplesPerSymbol(opts.sampleRate, symbolMs);
  const copy = encodeCopy(body, { ...opts, symbolMs });
  const stride = FRAME_SYMBOLS + RETRANSMIT_GAP_SYMBOLS;
  const copyStarts: number[] = [];
  const copyLengths: number[] = [];
  for (let c = 0; c < copies; c++) {
    copyStarts.push(symbolStart(c * stride, sps));
    copyLengths.push(copy.length);
  }
  const total = copies > 0 ? (copyStarts[copies - 1] as number) + copy.length : 0;
  const samples = new Float32Array(total);
  for (const start of copyStarts) samples.set(copy, start);
  return { samples, sampleRate: opts.sampleRate, symbolMs, copies, copyStarts, copyLengths };
}

/** Total airtime of a full transmission, in seconds. */
export function transmissionSeconds(symbolMs: number, copies = RETRANSMIT_COPIES): number {
  const symbols = copies * FRAME_SYMBOLS + Math.max(0, copies - 1) * RETRANSMIT_GAP_SYMBOLS;
  return (symbols * symbolMs) / 1000;
}
