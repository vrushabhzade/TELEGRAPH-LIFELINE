/**
 * Goertzel filter: energy of one frequency over a block of samples.
 *
 *   s[n]  = x[n] + c * s[n-1] - s[n-2],   c = 2 cos(2 pi f / fs)
 *   power = s1^2 + s2^2 - c * s1 * s2
 *
 * For a tone of amplitude A exactly at f over N samples, power is about (A N / 2)^2.
 */
export function goertzelCoeff(freqHz: number, sampleRate: number): number {
  return 2 * Math.cos((2 * Math.PI * freqHz) / sampleRate);
}

export function goertzelPower(
  x: ArrayLike<number>,
  start: number,
  length: number,
  freqHz: number,
  sampleRate: number,
): number {
  const c = goertzelCoeff(freqHz, sampleRate);
  let s1 = 0;
  let s2 = 0;
  const end = Math.min(x.length, start + length);
  for (let n = Math.max(0, start); n < end; n++) {
    const s0 = (x[n] as number) + c * s1 - s2;
    s2 = s1;
    s1 = s0;
  }
  return s1 * s1 + s2 * s2 - c * s1 * s2;
}
