/**
 * Radio controller: owns the microphone, the two speed decoders, the alert log,
 * and transmission. Half-duplex: the microphone is released while sending and
 * re-opened HALF_DUPLEX_TAIL_MS after playback ends.
 */
import { AudioBlockedError, getAudioContext, resumeAudio, setAudioSessionType } from '../audio/context.ts';
import { MicError, startMic, type MicSession } from '../audio/mic.ts';
import { play, type PlaybackHandle, type PlaybackOutcome, type PlaybackProgress } from '../audio/player.ts';
import { holdWakeLock, releaseWakeLock } from '../audio/wakelock.ts';
import { AlertLog, dedupKey, type AlertEntry } from '../core/dedup.ts';
import { alertToHeader, pack, type Alert, type RejectReason } from '../core/frame.ts';
import { SPEEDS, SPEED_IDS, type SpeedId } from '../core/generated/protocol.ts';
import { StreamDecoder, type FrameEvent } from '../core/modem/decoder.ts';
import { renderTransmission } from '../core/modem/encoder.ts';
import { LevelMeter } from '../core/modem/level.ts';
import { MessageIdAllocator } from '../core/msgid.ts';
import { bestSnr, qualityLabel, type QualityLabel } from '../core/quality.ts';
import type { KeyValueStore } from '../core/storage.ts';

export const HALF_DUPLEX_TAIL_MS = 300;
const METRICS_INTERVAL_MS = 200;

export type RadioMode = 'idle' | 'listening' | 'transmitting';

export interface RadioMetrics {
  levelDbfs: number;
  clipping: boolean;
  toneSnrDb: number | null;
  quality: QualityLabel;
  receiving: boolean;
  valid: number;
  rejected: Record<RejectReason, number>;
}

export interface RadioStatus {
  mode: RadioMode;
  listeningWanted: boolean;
  /** Mic processing settings the browser left on despite our request. */
  processingLeftOn: string[];
  error: string | null;
  /** Mic could not be re-opened after sending; the user must tap Resume listening. */
  needsResume: boolean;
}

export class Radio {
  readonly log: AlertLog;
  readonly ids: MessageIdAllocator;

  private mode: RadioMode = 'idle';
  private wantListen = false;
  private needsResume = false;
  private error: string | null = null;
  private processingLeftOn: string[] = [];
  private mic: MicSession | null = null;
  private decoders: StreamDecoder[] = [];
  private level: LevelMeter | null = null;
  private tx: PlaybackHandle | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private valid = 0;
  private readonly rejected: Record<RejectReason, number> = { crc: 0, version: 0, field: 0 };

  private readonly statusFns = new Set<(s: RadioStatus) => void>();
  private readonly metricsFns = new Set<(m: RadioMetrics) => void>();
  private readonly alertFns = new Set<(e: AlertEntry) => void>();

  constructor(store: KeyValueStore) {
    this.log = new AlertLog(store);
    this.ids = new MessageIdAllocator(store);
  }

  status(): RadioStatus {
    return {
      mode: this.mode,
      listeningWanted: this.wantListen,
      processingLeftOn: [...this.processingLeftOn],
      error: this.error,
      needsResume: this.needsResume,
    };
  }

  /** True while transmitting or listening. Used to hold off app updates. */
  get busy(): boolean {
    return this.mode !== 'idle';
  }

  onStatus(fn: (s: RadioStatus) => void): () => void {
    this.statusFns.add(fn);
    fn(this.status());
    return () => this.statusFns.delete(fn);
  }

  onMetrics(fn: (m: RadioMetrics) => void): () => void {
    this.metricsFns.add(fn);
    return () => this.metricsFns.delete(fn);
  }

  /** Called once per new (not duplicate) valid alert. */
  onNewAlert(fn: (e: AlertEntry) => void): () => void {
    this.alertFns.add(fn);
    return () => this.alertFns.delete(fn);
  }

  /** Start listening. Must be called from a user gesture (click handler). */
  async startListening(): Promise<void> {
    if (this.mode === 'listening') return;
    this.wantListen = true;
    this.needsResume = false;
    this.error = null;
    if (this.mode === 'transmitting') {
      this.emitStatus(); // will open after the transmission
      return;
    }
    const resuming = resumeAudio(); // synchronous start inside the gesture
    setAudioSessionType('play-and-record');
    try {
      await resuming;
      await this.openMic();
    } catch (err) {
      this.wantListen = false;
      this.error = err instanceof MicError || err instanceof AudioBlockedError ? err.message : 'Could not start listening.';
    }
    this.emitStatus();
  }

  stopListening(): void {
    this.wantListen = false;
    this.needsResume = false;
    this.closeMic();
    if (this.mode === 'listening') this.mode = 'idle';
    this.emitStatus();
  }

  /**
   * Transmit an alert (3 copies). Must be called from a user gesture.
   * Rejects with AudioBlockedError if audio cannot start.
   */
  async send(alert: Alert, speed: SpeedId, onProgress?: (p: PlaybackProgress) => void): Promise<PlaybackOutcome> {
    if (this.mode === 'transmitting') throw new Error('already transmitting');
    const resuming = resumeAudio(); // synchronous start inside the gesture
    setAudioSessionType('playback');
    const ctx = await resuming;

    this.closeMic();
    this.mode = 'transmitting';
    this.error = null;
    this.emitStatus();

    try {
      const body = pack(alert);
      this.ids.recordSentKey(dedupKey(alertToHeader(alert)));
      const tx = renderTransmission(body, { sampleRate: ctx.sampleRate, symbolMs: SPEEDS[speed].symbolMs });
      this.tx = play(ctx, tx, onProgress);
      return await this.tx.done;
    } finally {
      this.tx = null;
      await new Promise((r) => setTimeout(r, HALF_DUPLEX_TAIL_MS));
      this.mode = 'idle';
      if (this.wantListen) {
        setAudioSessionType('play-and-record');
        try {
          await this.openMic();
        } catch {
          this.needsResume = true;
        }
      }
      this.emitStatus();
    }
  }

  cancelSend(): void {
    this.tx?.cancel();
  }

  private async openMic(): Promise<void> {
    const ctx = getAudioContext();
    const decoders = SPEED_IDS.map((speed) => new StreamDecoder({ sampleRate: ctx.sampleRate, speed }));
    const level = new LevelMeter(ctx.sampleRate);
    const mic = await startMic(ctx, (chunk) => this.onSamples(chunk));
    this.decoders = decoders;
    this.level = level;
    this.mic = mic;
    this.processingLeftOn = mic.processingLeftOn;
    this.mode = 'listening';
    this.needsResume = false;
    this.timer ??= setInterval(() => this.emitMetrics(), METRICS_INTERVAL_MS);
    holdWakeLock();
  }

  private closeMic(): void {
    this.mic?.stop();
    this.mic = null;
    this.decoders = [];
    this.level = null;
    releaseWakeLock();
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private onSamples(chunk: Float32Array): void {
    if (this.mode !== 'listening') return;
    this.level?.push(chunk);
    for (const d of this.decoders) for (const e of d.push(chunk)) this.handleFrame(e);
  }

  private handleFrame(e: FrameEvent): void {
    if (!e.result.ok) {
      this.rejected[e.result.reason]++;
      return;
    }
    this.valid++;
    const own = this.ids.isOwnKey(dedupKey(e.result.header));
    const r = this.log.accept(e.result.alert, e.result.header, { speed: e.speed, toneSnrDb: e.toneSnrDb, own });
    if (r.kind === 'new') for (const fn of this.alertFns) fn(r.entry);
  }

  private emitMetrics(): void {
    const ms = this.decoders.map((d) => d.metrics());
    const toneSnrDb = bestSnr(ms.map((m) => m.toneSnrDb));
    const m: RadioMetrics = {
      levelDbfs: this.level?.levelDbfs ?? -Infinity,
      clipping: this.level?.clipping ?? false,
      toneSnrDb,
      quality: qualityLabel(toneSnrDb),
      receiving: ms.some((x) => x.receiving),
      valid: this.valid,
      rejected: { ...this.rejected },
    };
    for (const fn of this.metricsFns) fn(m);
  }

  private emitStatus(): void {
    const s = this.status();
    for (const fn of this.statusFns) fn(s);
  }
}
