/**
 * Streaming BFSK decoder for one speed profile.
 *
 * Pipeline (see design.md, "Decoder"):
 *  1. Filter bank: every S/8 samples a new window of length S starts, so eight
 *     windows overlap. Each runs Goertzel filters at the mark, space, and two
 *     probe frequencies. A finished window yields a soft value
 *     d = (a_mark - a_space) / (a_mark + a_space), where a = sqrt(energy).
 *     Using magnitudes makes d fall linearly with timing misalignment.
 *  2. Sync search: each of the 8 offset streams keeps its last 24 soft values
 *     and matches them against the preamble tail + sync word with at most
 *     SYNC_MAX_BIT_ERRORS errors. Matches within one symbol form a group, and
 *     the offset with the highest soft correlation starts a frame reader.
 *  3. Frame reader: reads the body symbols at its offset. At each bit
 *     transition, the window half a symbol earlier straddles the boundary, and
 *     its soft value (times the new bit's sign) is proportional to the timing
 *     error. A smoothed estimate moves the reader one window when it exceeds
 *     half a window. This tracks sample clock offsets.
 *  4. The finished body goes to frame.parse(). Only `ok` results are alerts.
 */
import { bitsToBytes } from '../bits.ts';
import { parse, type ParseResult, type RejectReason } from '../frame.ts';
import {
  BODY_BYTES,
  MARK_BIT,
  MARK_HZ,
  SPACE_HZ,
  SPEEDS,
  SYNC_MAX_BIT_ERRORS,
  SYNC_PATTERN_BITS,
  type SpeedId,
} from '../generated/protocol.ts';
import { samplesPerSymbol } from './encoder.ts';
import { goertzelCoeff } from './goertzel.ts';

/** Timing offsets evaluated per symbol. */
export const OFFSETS = 8;
/**
 * Off-tone probe filters for the noise estimate. Integer multiples of 40 Hz and
 * 20 Hz, so they are orthogonal to the tones over aligned windows at both speeds.
 */
export const PROBE_HZ: readonly [number, number] = [1680, 2720];
/**
 * Tone SNR below this is reported as "no signal". In pure white noise the
 * statistic averages about 4.4 dB and peaked at 8.1 dB over 300 s of simulation
 * (scripts/sim-probe.ts), so 10 dB keeps noise from showing a reading.
 */
export const NO_SIGNAL_DB = 10;
/** Averaging time for the tone SNR metric. */
export const SNR_WINDOW_SEC = 0.5;
/** Smoothing factor for the timing error estimate. */
export const TRACKING_ALPHA = 0.3;

const BODY_SYMBOLS = BODY_BYTES * 8;
const PATTERN_LEN = SYNC_PATTERN_BITS.length;
/** Soft values kept, in windows. Must cover the detection pattern plus margin for the timing bootstrap. */
const HISTORY = OFFSETS * (SYNC_PATTERN_BITS.length + 8);
const PATTERN_SIGN = SYNC_PATTERN_BITS.map((b) => (b === MARK_BIT ? 1 : -1));
const SPACE_BIT = 1 - MARK_BIT;

export interface DecoderOptions {
  sampleRate: number;
  speed: SpeedId;
  /** Timing tracking (default true). Tests turn it off for a negative control. */
  tracking?: boolean;
  /** Frames read concurrently, so false syncs cannot hide a real frame (default 4). */
  maxReaders?: number;
}

export interface FrameEvent {
  speed: SpeedId;
  result: ParseResult;
  /** Raw body bytes as read. Never display these unless result.ok. */
  bytes: Uint8Array;
  /** Sample index (from decoder start) of the first body symbol. */
  bodyStartSample: number;
  endSample: number;
  toneSnrDb: number | null;
}

export interface DecoderMetrics {
  speed: SpeedId;
  /** Tone SNR in dB over the last 500 ms, or null below NO_SIGNAL_DB. */
  toneSnrDb: number | null;
  /** True while a frame reader is active. */
  receiving: boolean;
  valid: number;
  rejected: Record<RejectReason, number>;
}

interface Window {
  w: number;
  start: number;
  end: number;
  s1m: number;
  s2m: number;
  s1s: number;
  s2s: number;
  s1a: number;
  s2a: number;
  s1b: number;
  s2b: number;
}

interface Reader {
  syncWindow: number;
  /** Window index of the next symbol's center. */
  next: number;
  bits: number[];
  lastBit: number;
  timing: number;
  firstBodyWindow: number;
}

interface Group {
  firstWindow: number;
  bestWindow: number;
  bestCorr: number;
}

export class StreamDecoder {
  readonly speed: SpeedId;
  readonly sampleRate: number;
  readonly samplesPerSymbol: number;
  private readonly hop: number;
  private readonly winLen: number;
  private readonly tracking: boolean;
  private readonly maxReaders: number;
  private readonly cm: number;
  private readonly cs: number;
  private readonly ca: number;
  private readonly cb: number;

  private samplesSeen = 0;
  private nextWindow = 0;
  private active: Window[] = [];
  private readonly soft = new Float64Array(HISTORY);
  /** Per offset: ring of the last PATTERN_LEN soft values. */
  private readonly offsetRing: Float64Array[] = [];
  private readonly offsetCount = new Int32Array(OFFSETS);
  private group: Group | null = null;
  private readers: Reader[] = [];
  /** Sync groups at or before this window are ignored (inside a decoded frame). */
  private suppressUntil = -1;

  // tone SNR metric
  private symTone = 0;
  private symNoise = 0;
  private symGroup = -1;
  private readonly snrTone: number[] = [];
  private readonly snrNoise: number[] = [];
  private readonly snrLen: number;

  private valid = 0;
  private readonly rejected: Record<RejectReason, number> = { crc: 0, version: 0, field: 0 };

  constructor(opts: DecoderOptions) {
    this.speed = opts.speed;
    this.sampleRate = opts.sampleRate;
    this.samplesPerSymbol = samplesPerSymbol(opts.sampleRate, SPEEDS[opts.speed].symbolMs);
    this.hop = this.samplesPerSymbol / OFFSETS;
    this.winLen = Math.round(this.samplesPerSymbol);
    this.tracking = opts.tracking ?? true;
    this.maxReaders = opts.maxReaders ?? 4;
    this.cm = goertzelCoeff(MARK_HZ, opts.sampleRate);
    this.cs = goertzelCoeff(SPACE_HZ, opts.sampleRate);
    this.ca = goertzelCoeff(PROBE_HZ[0], opts.sampleRate);
    this.cb = goertzelCoeff(PROBE_HZ[1], opts.sampleRate);
    for (let k = 0; k < OFFSETS; k++) this.offsetRing.push(new Float64Array(PATTERN_LEN));
    this.snrLen = Math.max(1, Math.round((SNR_WINDOW_SEC * 1000) / SPEEDS[opts.speed].symbolMs));
  }

  /** Discard all state, for example after this device transmits. Counters are kept. */
  reset(): void {
    this.active = [];
    this.readers = [];
    this.group = null;
    this.offsetCount.fill(0);
    this.snrTone.length = 0;
    this.snrNoise.length = 0;
    this.symGroup = -1;
    // Window numbering continues, so window indices stay aligned with samples.
    // Clearing the offset rings means a new sync needs a full fresh pattern.
  }

  metrics(): DecoderMetrics {
    let tone = 0;
    let noise = 0;
    for (let i = 0; i < this.snrTone.length; i++) {
      tone += this.snrTone[i] as number;
      noise += this.snrNoise[i] as number;
    }
    let snr: number | null = null;
    if (noise > 0 && tone > 0) {
      const db = 10 * Math.log10(tone / noise);
      snr = db >= NO_SIGNAL_DB ? db : null;
    }
    return {
      speed: this.speed,
      toneSnrDb: snr,
      receiving: this.readers.length > 0,
      valid: this.valid,
      rejected: { ...this.rejected },
    };
  }

  /** Feed microphone samples. Returns frames completed in this chunk (valid and rejected). */
  push(chunk: ArrayLike<number>): FrameEvent[] {
    const events: FrameEvent[] = [];
    const chunkStart = this.samplesSeen;
    const chunkEnd = chunkStart + chunk.length;

    while (Math.round(this.nextWindow * this.hop) < chunkEnd) {
      const start = Math.round(this.nextWindow * this.hop);
      this.active.push({
        w: this.nextWindow,
        start,
        end: start + this.winLen,
        s1m: 0, s2m: 0, s1s: 0, s2s: 0, s1a: 0, s2a: 0, s1b: 0, s2b: 0,
      });
      this.nextWindow++;
    }

    const { cm, cs, ca, cb } = this;
    for (const win of this.active) {
      const from = Math.max(win.start, chunkStart);
      const to = Math.min(win.end, chunkEnd);
      let { s1m, s2m, s1s, s2s, s1a, s2a, s1b, s2b } = win;
      for (let n = from; n < to; n++) {
        const x = chunk[n - chunkStart] as number;
        let t = x + cm * s1m - s2m;
        s2m = s1m;
        s1m = t;
        t = x + cs * s1s - s2s;
        s2s = s1s;
        s1s = t;
        t = x + ca * s1a - s2a;
        s2a = s1a;
        s1a = t;
        t = x + cb * s1b - s2b;
        s2b = s1b;
        s1b = t;
      }
      win.s1m = s1m; win.s2m = s2m; win.s1s = s1s; win.s2s = s2s;
      win.s1a = s1a; win.s2a = s2a; win.s1b = s1b; win.s2b = s2b;
    }

    let done = 0;
    while (done < this.active.length && (this.active[done] as Window).end <= chunkEnd) {
      this.finishWindow(this.active[done] as Window, events);
      done++;
    }
    if (done > 0) this.active.splice(0, done);
    this.samplesSeen = chunkEnd;
    return events;
  }

  private finishWindow(win: Window, events: FrameEvent[]): void {
    const em = Math.max(0, win.s1m * win.s1m + win.s2m * win.s2m - this.cm * win.s1m * win.s2m);
    const es = Math.max(0, win.s1s * win.s1s + win.s2s * win.s2s - this.cs * win.s1s * win.s2s);
    const ea = Math.max(0, win.s1a * win.s1a + win.s2a * win.s2a - this.ca * win.s1a * win.s2a);
    const eb = Math.max(0, win.s1b * win.s1b + win.s2b * win.s2b - this.cb * win.s1b * win.s2b);
    const am = Math.sqrt(em);
    const as = Math.sqrt(es);
    const d = (am - as) / (am + as + 1e-12);
    const w = win.w;
    this.soft[w % HISTORY] = d;

    this.updateSnr(w, Math.max(em, es), (ea + eb) / 2);
    // Sync first: a group closing at w may start a reader whose first body symbol is w.
    this.searchSync(w, d);
    this.runReaders(w, events);
  }

  private updateSnr(w: number, tone: number, noise: number): void {
    const g = Math.floor(w / OFFSETS);
    if (g !== this.symGroup) {
      if (this.symGroup >= 0) {
        this.snrTone.push(this.symTone);
        this.snrNoise.push(this.symNoise);
        if (this.snrTone.length > this.snrLen) {
          this.snrTone.shift();
          this.snrNoise.shift();
        }
      }
      this.symGroup = g;
      this.symTone = 0;
      this.symNoise = 0;
    }
    // Tone: best-aligned window of this symbol. Noise: mean probe energy over all
    // windows (unbiased). In pure noise the max-of-windows tone statistic reads a
    // few dB high, which NO_SIGNAL_DB accounts for.
    if (tone > this.symTone) this.symTone = tone;
    this.symNoise += noise / OFFSETS;
  }

  private softAt(w: number): number {
    return this.soft[((w % HISTORY) + HISTORY) % HISTORY] as number;
  }

  private searchSync(w: number, d: number): void {
    const k = w % OFFSETS;
    const ring = this.offsetRing[k] as Float64Array;
    const count = this.offsetCount[k] as number;
    ring[count % PATTERN_LEN] = d;
    this.offsetCount[k] = count + 1;

    // Close an expired group and start its reader.
    if (this.group && w > this.group.firstWindow + OFFSETS - 1) {
      this.startReader(this.group.bestWindow);
      this.group = null;
    }

    if (count + 1 < PATTERN_LEN || w <= this.suppressUntil) return;
    let errors = 0;
    let corr = 0;
    const base = count + 1; // oldest element index
    for (let i = 0; i < PATTERN_LEN; i++) {
      const v = ring[(base + i) % PATTERN_LEN] as number;
      const sign = PATTERN_SIGN[i] as number;
      if (v * sign <= 0) errors++;
      corr += v * sign;
    }
    if (errors > SYNC_MAX_BIT_ERRORS) return;
    if (!this.group) {
      this.group = { firstWindow: w, bestWindow: w, bestCorr: corr };
    } else if (corr > this.group.bestCorr) {
      this.group.bestWindow = w;
      this.group.bestCorr = corr;
    }
  }

  private startReader(syncWindow: number): void {
    if (this.readers.length >= this.maxReaders) return;
    // Bootstrap the timing estimate from the transitions in the detection pattern.
    let sum = 0;
    let n = 0;
    for (let i = 1; i < PATTERN_LEN; i++) {
      const cur = PATTERN_SIGN[PATTERN_LEN - i] as number;
      const prev = PATTERN_SIGN[PATTERN_LEN - i - 1] as number;
      if (cur === prev) continue;
      const center = syncWindow - (i - 1) * OFFSETS;
      sum += this.straddleError(center, cur);
      n++;
    }
    this.readers.push({
      syncWindow,
      next: syncWindow + OFFSETS,
      bits: [],
      lastBit: SYNC_PATTERN_BITS[PATTERN_LEN - 1] as number,
      timing: n > 0 ? sum / n : 0,
      firstBodyWindow: syncWindow + OFFSETS,
    });
  }

  /**
   * Timing error in windows (positive = our windows are late) from the window
   * half a symbol before `center`, which straddles the boundary into a symbol of sign `sign`.
   */
  private straddleError(center: number, sign: number): number {
    const dMid = this.softAt(center - OFFSETS / 2);
    return dMid * sign * (OFFSETS / 2);
  }

  private runReaders(w: number, events: FrameEvent[]): void {
    if (this.readers.length === 0) return;
    const finished: Reader[] = [];
    for (const r of this.readers) {
      if (w !== r.next) continue;
      const d = this.softAt(w);
      const bit = d > 0 ? MARK_BIT : SPACE_BIT;
      if (bit !== r.lastBit) {
        const err = this.straddleError(w, bit === MARK_BIT ? 1 : -1);
        r.timing = (1 - TRACKING_ALPHA) * r.timing + TRACKING_ALPHA * err;
      }
      r.bits.push(bit);
      r.lastBit = bit;
      let move = 0;
      if (this.tracking) {
        if (r.timing > 0.5) {
          move = -1;
          r.timing -= 1;
        } else if (r.timing < -0.5) {
          move = 1;
          r.timing += 1;
        }
      }
      r.next += OFFSETS + move;
      if (r.bits.length === BODY_SYMBOLS) finished.push(r);
    }
    for (const r of finished) {
      this.readers.splice(this.readers.indexOf(r), 1);
      this.finishReader(r, w, events);
    }
  }

  private finishReader(r: Reader, w: number, events: FrameEvent[]): void {
    const bytes = bitsToBytes(r.bits);
    const result = parse(bytes);
    if (result.ok) {
      this.valid++;
      // Drop readers and future sync groups that started inside this frame.
      this.readers = this.readers.filter((o) => o.syncWindow <= r.syncWindow - OFFSETS);
      this.suppressUntil = Math.max(this.suppressUntil, w + OFFSETS);
      if (this.group && this.group.firstWindow <= this.suppressUntil) this.group = null;
    } else {
      this.rejected[result.reason]++;
    }
    events.push({
      speed: this.speed,
      result,
      bytes,
      bodyStartSample: Math.round(r.firstBodyWindow * this.hop),
      endSample: Math.round(w * this.hop) + this.winLen,
      toneSnrDb: this.metrics().toneSnrDb,
    });
  }
}
