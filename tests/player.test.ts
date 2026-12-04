import { describe, expect, it } from 'vitest';
import { play } from '../src/audio/player.ts';
import type { Transmission } from '../src/core/modem/encoder.ts';

class FakeSource {
  buffer: AudioBuffer | null = null;
  onended: (() => void) | null = null;
  stopCalls = 0;
  connect(): void {}
  disconnect(): void {}
  start(): void {}
  stop(): void {
    this.stopCalls++;
  }
}

describe('Web Audio playback', () => {
  it('stops synchronously when Cancel is tapped, within the 100 ms requirement', async () => {
    const source = new FakeSource();
    const ctx = {
      currentTime: 0,
      destination: {},
      createBuffer: () => ({ copyToChannel: () => {} }),
      createBufferSource: () => source,
    } as unknown as AudioContext;
    const tx: Transmission = {
      samples: new Float32Array(4800),
      sampleRate: 48000,
      symbolMs: 25,
      copies: 1,
      copyStarts: [0],
      copyLengths: [4800],
    };

    const handle = play(ctx, tx);
    const started = performance.now();
    handle.cancel();
    const elapsed = performance.now() - started;

    expect(source.stopCalls).toBe(1);
    expect(elapsed).toBeLessThan(100);
    await expect(handle.done).resolves.toBe('cancelled');
    handle.cancel();
    expect(source.stopCalls).toBe(1);
  });
});
