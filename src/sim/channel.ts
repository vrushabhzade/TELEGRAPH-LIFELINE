/**
 * Simulated acoustic channel (design.md, "Channel model"). Deterministic for a given seed.
 *
 * Applied in order:
 *  1. Clock offset: done by the caller, who renders the encoder at fs * (1 + ppm 1e-6).
 *  2. Band limit (distortion > 0): 2nd-order Butterworth high-pass 300 Hz and low-pass 4 kHz.
 *  3. Echo (distortion > 0): one reflection of gain 0.4 * distortion at 12 ms.
 *  4. Soft clipping (distortion > 0): y = A tanh(g x / A) / tanh(g), g = 1 + 9 * distortion.
 *  5. White Gaussian noise with RMS = noiseLevel * signal RMS (measured after distortion).
 *  6. Noise-only padding before and after.
 */
import { Prng } from './prng.ts';

export const BAND_LOW_HZ = 300;
export const BAND_HIGH_HZ = 4000;
export const ECHO_DELAY_SEC = 0.012;
export const ECHO_GAIN_PER_DISTORTION = 0.4;
export const DEFAULT_PAD_SEC = 0.5;

export interface ChannelOptions {
  sampleRate: number;
  /** Noise RMS divided by signal RMS. 0 = no noise. */
  noiseLevel: number;
  /** 0-1. 0 = ideal channel. */
  distortion: number;
  seed: number;
  padSec?: number;
  /** Sample ranges [start, end) holding signal, used to measure signal RMS. Defaults to the whole input. */
  activeRanges?: readonly (readonly [number, number])[];
}

export interface ChannelOutput {
  samples: Float32Array;
  /** Samples of padding added before the signal. */
  padSamples: number;
  signalRms: number;
  noiseRms: number;
}

class Biquad {
  private x1 = 0;
  private x2 = 0;
  private y1 = 0;
  private y2 = 0;
  constructor(
    private readonly b0: number,
    private readonly b1: number,
    private readonly b2: number,
    private readonly a1: number,
    private readonly a2: number,
  ) {}

  static lowpass(fc: number, fs: number, q = Math.SQRT1_2): Biquad {
    const w = (2 * Math.PI * fc) / fs;
    const alpha = Math.sin(w) / (2 * q);
    const cos = Math.cos(w);
    const a0 = 1 + alpha;
    return new Biquad((1 - cos) / 2 / a0, (1 - cos) / a0, (1 - cos) / 2 / a0, (-2 * cos) / a0, (1 - alpha) / a0);
  }

  static highpass(fc: number, fs: number, q = Math.SQRT1_2): Biquad {
    const w = (2 * Math.PI * fc) / fs;
    const alpha = Math.sin(w) / (2 * q);
    const cos = Math.cos(w);
    const a0 = 1 + alpha;
    return new Biquad((1 + cos) / 2 / a0, -(1 + cos) / a0, (1 + cos) / 2 / a0, (-2 * cos) / a0, (1 - alpha) / a0);
  }

  process(x: number): number {
    const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1;
    this.x1 = x;
    this.y2 = this.y1;
    this.y1 = y;
    return y;
  }
}

export function validateChannelOptions(opts: ChannelOptions): void {
  if (!Number.isFinite(opts.noiseLevel) || opts.noiseLevel < 0) throw new RangeError('noiseLevel must be >= 0');
  if (!Number.isFinite(opts.distortion) || opts.distortion < 0 || opts.distortion > 1) {
    throw new RangeError('distortion must be between 0 and 1');
  }
  if (!(opts.sampleRate > 0)) throw new RangeError('sampleRate must be > 0');
}

export function applyChannel(input: Float32Array, opts: ChannelOptions): ChannelOutput {
  validateChannelOptions(opts);
  const fs = opts.sampleRate;
  const d = opts.distortion;
  let x = Float32Array.from(input);

  if (d > 0) {
    const hp = Biquad.highpass(BAND_LOW_HZ, fs);
    const lp = Biquad.lowpass(BAND_HIGH_HZ, fs);
    for (let n = 0; n < x.length; n++) x[n] = lp.process(hp.process(x[n] as number));

    const delay = Math.round(ECHO_DELAY_SEC * fs);
    const gain = ECHO_GAIN_PER_DISTORTION * d;
    const echoed = new Float32Array(x.length + delay);
    echoed.set(x, 0);
    for (let n = 0; n < x.length; n++) echoed[n + delay] = (echoed[n + delay] as number) + gain * (x[n] as number);
    x = echoed;

    let peak = 0;
    for (let n = 0; n < x.length; n++) peak = Math.max(peak, Math.abs(x[n] as number));
    if (peak > 0) {
      const g = 1 + 9 * d;
      const norm = Math.tanh(g);
      for (let n = 0; n < x.length; n++) x[n] = (peak * Math.tanh((g * (x[n] as number)) / peak)) / norm;
    }
  }

  const ranges = opts.activeRanges ?? [[0, input.length] as const];
  let sumSq = 0;
  let count = 0;
  for (const [a, b] of ranges) {
    for (let n = a; n < Math.min(b, x.length); n++) {
      sumSq += (x[n] as number) * (x[n] as number);
      count++;
    }
  }
  const signalRms = count > 0 ? Math.sqrt(sumSq / count) : 0;
  const noiseRms = opts.noiseLevel * signalRms;

  const pad = Math.round((opts.padSec ?? DEFAULT_PAD_SEC) * fs);
  const out = new Float32Array(pad + x.length + pad);
  out.set(x, pad);
  if (noiseRms > 0) {
    const rng = new Prng(opts.seed);
    for (let n = 0; n < out.length; n++) out[n] = (out[n] as number) + noiseRms * rng.gaussian();
  }
  return { samples: out, padSamples: pad, signalRms, noiseRms };
}

/** White Gaussian noise only, for false-accept tests. */
export function noiseOnly(seconds: number, sampleRate: number, rms: number, seed: number): Float32Array {
  const rng = new Prng(seed);
  const out = new Float32Array(Math.round(seconds * sampleRate));
  for (let n = 0; n < out.length; n++) out[n] = rms * rng.gaussian();
  return out;
}
