/**
 * Headcount control model for the Send view. Pure and DOM-free so Node tests
 * can import it. The range 0..HEADCOUNT_MAX comes from the protocol field width.
 */
import { HEADCOUNT_MAX } from '../core/compose.ts';

/** Quick chips, in display order (Req 6.7). */
export const HEADCOUNT_CHIPS = ['1', '2', '3', '5', '10+', 'Unknown'] as const;
export type ChipId = (typeof HEADCOUNT_CHIPS)[number];

/** Headcount a chip sets: "10+" is exactly 10, "Unknown" is 0 (Req 6.8–6.10). */
export function chipValue(chip: ChipId): number {
  if (chip === '10+') return 10;
  if (chip === 'Unknown') return 0;
  return Number(chip);
}

/** A chip is selected while the headcount equals its value (Req 6.11). */
export function chipSelected(chip: ChipId, headcount: number): boolean {
  return headcount === chipValue(chip);
}

/** Round and clamp to 0..HEADCOUNT_MAX. NaN becomes 0. */
export function clampHeadcount(n: number): number {
  if (Number.isNaN(n)) return 0;
  return Math.max(0, Math.min(HEADCOUNT_MAX, Math.round(n)));
}

const INTEGER_RE = /^[+-]?\d+$/;

/** Base-10 integer text gives the clamped value; any other text gives 0 (Req 6.12, 6.13). */
export function parseCount(text: string): number {
  const t = text.trim();
  if (!INTEGER_RE.test(t)) return 0;
  return clampHeadcount(Number(t));
}

/** Count field text: "-" for 0 (not specified), otherwise the number (Req 6.1, 6.10). */
export function headcountDisplay(headcount: number): string {
  return headcount === 0 ? '-' : String(headcount);
}

export function minusDisabled(headcount: number): boolean {
  return headcount === 0;
}

export function plusDisabled(headcount: number): boolean {
  return headcount === HEADCOUNT_MAX;
}
