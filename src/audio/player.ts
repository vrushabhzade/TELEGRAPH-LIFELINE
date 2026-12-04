/**
 * Plays a rendered Transmission through Web Audio as a single AudioBuffer,
 * which gives sample-exact timing and keeps the encoder's phase continuity.
 */
import type { Transmission } from '../core/modem/encoder.ts';

export interface PlaybackProgress {
  /** 1-based copy currently playing, or the last copy during the tail. */
  copy: number;
  copies: number;
  elapsedSec: number;
  totalSec: number;
}

export type PlaybackOutcome = 'ended' | 'cancelled';

export interface PlaybackHandle {
  readonly done: Promise<PlaybackOutcome>;
  cancel(): void;
}

const START_DELAY_SEC = 0.05;
const PROGRESS_INTERVAL_MS = 100;

export function play(
  ctx: AudioContext,
  tx: Transmission,
  onProgress?: (p: PlaybackProgress) => void,
): PlaybackHandle {
  const buffer = ctx.createBuffer(1, tx.samples.length, tx.sampleRate);
  buffer.copyToChannel(tx.samples, 0);
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.connect(ctx.destination);

  const startAt = ctx.currentTime + START_DELAY_SEC;
  const totalSec = tx.samples.length / tx.sampleRate;
  let finished = false;
  let resolveDone!: (o: PlaybackOutcome) => void;
  const done = new Promise<PlaybackOutcome>((r) => (resolveDone = r));

  const report = () => {
    if (!onProgress) return;
    const elapsedSec = Math.min(totalSec, Math.max(0, ctx.currentTime - startAt));
    const elapsedSamples = elapsedSec * tx.sampleRate;
    let copy = 1;
    for (let c = 0; c < tx.copies; c++) if (elapsedSamples >= (tx.copyStarts[c] as number)) copy = c + 1;
    onProgress({ copy, copies: tx.copies, elapsedSec, totalSec });
  };
  const timer = setInterval(report, PROGRESS_INTERVAL_MS);

  const finish = (outcome: PlaybackOutcome) => {
    if (finished) return;
    finished = true;
    clearInterval(timer);
    try {
      source.disconnect();
    } catch {
      // already disconnected
    }
    report();
    resolveDone(outcome);
  };

  source.onended = () => finish('ended');
  source.start(startAt);
  report();

  return {
    done,
    cancel() {
      if (finished) return;
      try {
        source.stop();
      } catch {
        // not started or already stopped
      }
      finish('cancelled');
    },
  };
}
