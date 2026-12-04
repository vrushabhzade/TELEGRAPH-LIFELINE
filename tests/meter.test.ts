import { describe, expect, it } from 'vitest';
import { LevelMeter } from '../src/core/modem/level.ts';
import { FAIR_DB, GOOD_DB, bestSnr, qualityLabel } from '../src/core/quality.ts';
import { StreamDecoder } from '../src/core/modem/decoder.ts';
import { encodeCopy } from '../src/core/modem/encoder.ts';
import { fromHex } from '../src/core/bits.ts';
import { EXAMPLES } from '../src/core/generated/protocol.ts';
import { applyChannel } from '../src/sim/channel.ts';

describe('quality label', () => {
  it('uses the design thresholds', () => {
    expect(GOOD_DB).toBe(15);
    expect(FAIR_DB).toBe(12);
    expect(qualityLabel(null)).toBe('none');
    expect(qualityLabel(11.9)).toBe('poor');
    expect(qualityLabel(12)).toBe('fair');
    expect(qualityLabel(14.9)).toBe('fair');
    expect(qualityLabel(15)).toBe('good');
    expect(bestSnr([null, 12, 20, null])).toBe(20);
    expect(bestSnr([null, null])).toBeNull();
  });

  it('does not depend on input level alone: tone SNR is unchanged by gain', () => {
    const body = fromHex(EXAMPLES[0]!.bodyHex);
    const clean = encodeCopy(body, { sampleRate: 48000 });
    const readings: (number | null)[] = [];
    for (const gain of [0.05, 1]) {
      const ch = applyChannel(clean.map((v) => v * gain), { sampleRate: 48000, noiseLevel: 0.3, distortion: 0, seed: 5 });
      const d = new StreamDecoder({ sampleRate: 48000, speed: 'slow' });
      d.push(ch.samples.subarray(0, ch.padSamples + clean.length / 2));
      readings.push(d.metrics().toneSnrDb);
    }
    expect(readings[0]).not.toBeNull();
    expect(Math.abs(readings[0]! - readings[1]!)).toBeLessThan(0.01);
  });

  it('a loud input with no tones reads "No signal"', () => {
    const d = new StreamDecoder({ sampleRate: 48000, speed: 'slow' });
    const noise = new Float32Array(48000 * 2);
    let s = 1;
    for (let i = 0; i < noise.length; i++) {
      s = (s * 16807) % 2147483647;
      noise[i] = (s / 2147483647 - 0.5) * 1.6;
    }
    d.push(noise);
    expect(qualityLabel(d.metrics().toneSnrDb)).toBe('none');
  });
});

describe('level meter', () => {
  it('reports RMS in dBFS', () => {
    const m = new LevelMeter(48000);
    const x = new Float32Array(48000 * 0.2).map((_, i) => 0.9 * Math.sin((2 * Math.PI * 1000 * i) / 48000));
    m.push(x);
    // Sine RMS is peak / sqrt(2): 20 log10(0.9 / sqrt(2)) = -3.93 dBFS.
    expect(m.levelDbfs).toBeCloseTo(-3.93, 1);
    expect(m.clipping).toBe(false);
    // A full-scale sine spends about 9% of samples at or above 0.99, which is clipping territory.
    const full = new LevelMeter(48000);
    full.push(x.map((v) => v / 0.9));
    expect(full.clipping).toBe(true);
  });

  it('detects clipping when more than 1% of samples are at full scale', () => {
    const m = new LevelMeter(48000);
    const x = new Float32Array(24000).fill(0.2);
    for (let i = 0; i < 24000; i += 50) x[i] = 1; // 2%
    m.push(x);
    expect(m.clipping).toBe(true);
    const m2 = new LevelMeter(48000);
    const y = new Float32Array(24000).fill(0.2);
    for (let i = 0; i < 24000; i += 200) y[i] = 1; // 0.5%
    m2.push(y);
    expect(m2.clipping).toBe(false);
  });

  it('forgets old clipping after the window passes', () => {
    const m = new LevelMeter(48000);
    m.push(new Float32Array(2048).fill(1));
    expect(m.clipping).toBe(true);
    for (let i = 0; i < 20; i++) m.push(new Float32Array(2048).fill(0.1));
    expect(m.clipping).toBe(false);
    expect(m.levelDbfs).toBeCloseTo(-20, 1);
  });

  it('reports silence as -Infinity dBFS', () => {
    const m = new LevelMeter(48000);
    m.push(new Float32Array(2048));
    expect(m.levelDbfs).toBe(-Infinity);
  });
});
