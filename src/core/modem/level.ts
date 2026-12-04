/** Input level (RMS dBFS) and clipping detection over short sliding windows. */

export const LEVEL_WINDOW_SEC = 0.2;
export const CLIP_WINDOW_SEC = 0.5;
export const CLIP_THRESHOLD = 0.99;
export const CLIP_FRACTION = 0.01;

interface Block {
  n: number;
  sumSq: number;
  clipped: number;
}

export class LevelMeter {
  private blocks: Block[] = [];
  private readonly keep: number;

  constructor(private readonly sampleRate: number) {
    this.keep = Math.ceil(sampleRate * Math.max(LEVEL_WINDOW_SEC, CLIP_WINDOW_SEC));
  }

  push(chunk: ArrayLike<number>): void {
    let sumSq = 0;
    let clipped = 0;
    for (let i = 0; i < chunk.length; i++) {
      const v = chunk[i] as number;
      sumSq += v * v;
      if (Math.abs(v) >= CLIP_THRESHOLD) clipped++;
    }
    this.blocks.push({ n: chunk.length, sumSq, clipped });
    let total = 0;
    for (const b of this.blocks) total += b.n;
    while (this.blocks.length > 1 && total - (this.blocks[0] as Block).n >= this.keep) {
      total -= (this.blocks.shift() as Block).n;
    }
  }

  private recent(seconds: number): Block {
    const want = this.sampleRate * seconds;
    const acc: Block = { n: 0, sumSq: 0, clipped: 0 };
    for (let i = this.blocks.length - 1; i >= 0 && acc.n < want; i--) {
      const b = this.blocks[i] as Block;
      acc.n += b.n;
      acc.sumSq += b.sumSq;
      acc.clipped += b.clipped;
    }
    return acc;
  }

  /** RMS level over the last 200 ms in dBFS (a full-scale sine is about -3 dBFS). */
  get levelDbfs(): number {
    const r = this.recent(LEVEL_WINDOW_SEC);
    if (r.n === 0 || r.sumSq === 0) return -Infinity;
    return 10 * Math.log10(r.sumSq / r.n);
  }

  /** True when more than 1% of samples in the last 500 ms are at or above 0.99. */
  get clipping(): boolean {
    const r = this.recent(CLIP_WINDOW_SEC);
    return r.n > 0 && r.clipped / r.n > CLIP_FRACTION;
  }
}
