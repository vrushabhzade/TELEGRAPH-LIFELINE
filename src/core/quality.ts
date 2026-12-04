/**
 * Signal-quality label from the tone SNR (design.md, "Signal-Quality Meter").
 * Input level never affects the label.
 *
 * In white noise, 15 dB tone SNR gives a bit error rate near 7e-8 and 12 dB
 * near 2e-4 (above 98% frame success). Recalibrate on real phones (task 6.3).
 */
export const GOOD_DB = 15;
export const FAIR_DB = 12;

export type QualityLabel = 'none' | 'poor' | 'fair' | 'good';

export function qualityLabel(toneSnrDb: number | null): QualityLabel {
  if (toneSnrDb === null || !Number.isFinite(toneSnrDb)) return 'none';
  if (toneSnrDb >= GOOD_DB) return 'good';
  if (toneSnrDb >= FAIR_DB) return 'fair';
  return 'poor';
}

export const QUALITY_TEXT: Record<QualityLabel, string> = {
  none: 'No signal',
  poor: 'Poor',
  fair: 'Fair',
  good: 'Good',
};

/** Pick the better of several tone SNR readings (one per speed decoder). */
export function bestSnr(values: readonly (number | null)[]): number | null {
  let best: number | null = null;
  for (const v of values) if (v !== null && (best === null || v > best)) best = v;
  return best;
}
