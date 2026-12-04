// Pure Send bar state machine and Pending_Alert (Req 11). No DOM access, so it stays
// importable from Node tests. The model keeps the Alert last handed to radio.send so
// Resend, "Send again", and "Try again" reuse one Message_ID.
import type { Alert } from '../core/frame.ts';
import type { SpeedId } from '../core/generated/protocol.ts';
import { speedEstimate } from './labels.ts';

export type TxState = 'compose' | 'sending' | 'sent' | 'cancelled' | 'audioBlocked' | 'error';

/** The Alert most recently handed to radio.send, plus the speed it was last sent at. */
export interface PendingAlert {
  /** The exact object passed to radio.send; alert.messageId is the allocated Message_ID. */
  alert: Alert;
  /** Speed of the most recent transmission; Resend from Sent reuses this. */
  speed: SpeedId;
}

export interface TxModel {
  state: TxState;
  pending: PendingAlert | null;
}

export const INITIAL_TX: TxModel = { state: 'compose', pending: null };

export type TxEvent =
  /** Send with no pending: the caller already allocated the id and built the alert. */
  | { t: 'send'; alert: Alert; speed: SpeedId }
  /** Send again / Try again: reuse pending at the current speed selection. */
  | { t: 'retry'; speed: SpeedId }
  /** Resend from Sent: reuse pending at its stored (original) speed. */
  | { t: 'resend' }
  | { t: 'ended' }
  | { t: 'cancelled' }
  | { t: 'audioBlocked' }
  | { t: 'error' }
  /** Speed selector moved: keep pending and its id. */
  | { t: 'speedChange'; speed: SpeedId }
  /** Type, headcount, or location edit: discard pending, return to compose. */
  | { t: 'edit' }
  /** Discard pending, return to compose. */
  | { t: 'done' };

/** States from which a transmission can be retried with the same pending Alert. */
function isRetryable(s: TxState): boolean {
  return s === 'cancelled' || s === 'audioBlocked' || s === 'error';
}

/** Applies the design transition table. Undefined transitions return `m` unchanged. */
export function txReduce(m: TxModel, e: TxEvent): TxModel {
  switch (e.t) {
    case 'send':
      return m.state === 'compose' ? { state: 'sending', pending: { alert: e.alert, speed: e.speed } } : m;
    case 'retry':
      return isRetryable(m.state) && m.pending !== null
        ? { state: 'sending', pending: { alert: m.pending.alert, speed: e.speed } }
        : m;
    case 'resend':
      return m.state === 'sent' && m.pending !== null ? { state: 'sending', pending: m.pending } : m;
    case 'ended':
      return m.state === 'sending' ? { state: 'sent', pending: m.pending } : m;
    case 'cancelled':
    case 'audioBlocked':
    case 'error':
      return m.state === 'sending' ? { state: e.t, pending: m.pending } : m;
    case 'speedChange':
      return m;
    case 'edit':
      return m.state === 'compose' || isRetryable(m.state) ? { state: 'compose', pending: null } : m;
    case 'done':
      return m.state === 'sent' ? { state: 'compose', pending: null } : m;
    default:
      return m;
  }
}

/** The next Send_Button activation must allocate a new Message_ID exactly when there is no pending Alert. */
export function needsNewId(m: TxModel): boolean {
  return m.pending === null;
}

const LABEL_PREFIX: Readonly<Record<TxState, string>> = {
  compose: 'Send alert',
  sending: 'Send alert',
  sent: 'Send alert',
  cancelled: 'Send again',
  audioBlocked: 'Try again',
  error: 'Try again',
};

/** Button label for the current model and the selected speed, e.g. "Send alert · ~9 s". */
export function sendButtonLabel(m: TxModel, speed: SpeedId, hasType: boolean): string {
  if (!hasType) return 'Choose an alert type';
  return `${LABEL_PREFIX[m.state]} · ${speedEstimate(speed)}`;
}

/** Compose controls are locked exactly while transmitting or after a completed send. */
export function controlsLocked(s: TxState): boolean {
  return s === 'sending' || s === 'sent';
}

/** Whole seconds left, never negative. */
export function remainingSeconds(totalSec: number, elapsedSec: number): number {
  return Math.max(0, Math.ceil(totalSec - elapsedSec));
}

/**
 * Pure Send-click logic. With no pending Alert it calls `allocate()` exactly once, builds the
 * Alert with `build(id)`, and returns `send`. Otherwise it never allocates: `resend` from sent,
 * `retry` at the current speed from cancelled, audioBlocked, or error, and null while sending.
 */
export function sendClickEvent(
  m: TxModel,
  speed: SpeedId,
  allocate: () => number,
  build: (id: number) => Alert,
): TxEvent | null {
  if (needsNewId(m)) return { t: 'send', alert: build(allocate()), speed };
  if (m.state === 'sent') return { t: 'resend' };
  if (isRetryable(m.state)) return { t: 'retry', speed };
  return null;
}
