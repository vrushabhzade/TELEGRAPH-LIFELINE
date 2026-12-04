/**
 * AudioWorklet that forwards raw microphone samples to the main thread in
 * batches of BATCH samples, using transferable buffers. No processing here.
 * This file runs in AudioWorkletGlobalScope and must not import anything.
 */

const BATCH = 2048;

class CaptureProcessor extends AudioWorkletProcessor {
  private buf = new Float32Array(BATCH);
  private n = 0;

  process(inputs: Float32Array[][]): boolean {
    const ch = inputs[0]?.[0];
    if (ch) {
      let i = 0;
      while (i < ch.length) {
        const take = Math.min(ch.length - i, BATCH - this.n);
        this.buf.set(ch.subarray(i, i + take), this.n);
        this.n += take;
        i += take;
        if (this.n === BATCH) {
          this.port.postMessage(this.buf, [this.buf.buffer]);
          this.buf = new Float32Array(BATCH);
          this.n = 0;
        }
      }
    }
    return true;
  }
}

registerProcessor('tl-capture', CaptureProcessor);
