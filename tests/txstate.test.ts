import { describe, expect, it } from 'vitest';
import {
  INITIAL_TX,
  controlsLocked,
  remainingSeconds,
  sendButtonLabel,
  sendClickEvent,
  txReduce,
  type TxEvent,
  type TxModel,
  type TxState,
} from '../src/app/txstate.ts';
import { speedEstimate } from '../src/app/labels.ts';
import type { Alert } from '../src/core/frame.ts';
import { ALERT_TYPE_LIST, SPEEDS, type SpeedId } from '../src/core/generated/protocol.ts';
import { Prng } from '../src/sim/prng.ts';

const ITERATIONS = 100;

/** Random total in [0, 40) s: whole, fractional, or exactly 0 (covers both speeds' ~9 s and ~18 s). */
function genTotal(rng: Prng): number {
  const pick = rng.int(4);
  if (pick === 0) return 0;
  if (pick === 1) return rng.int(40);
  return rng.next() * 40;
}

/**
 * Non-decreasing elapsed sequence from 0 to past `total`. Steps mix zero (repeated ticks),
 * small fractional, and whole-second increments, and the last value overshoots the total.
 */
function genElapsed(rng: Prng, total: number): number[] {
  const out: number[] = [0];
  let t = 0;
  const end = total + 1 + rng.next() * 5;
  while (t < end) {
    const pick = rng.int(4);
    // pick 0 leaves t unchanged: a repeated tick at the same elapsed time.
    if (pick === 1) t += rng.next() * 0.25;
    else if (pick === 2) t += rng.next() * 1.5;
    else t += 1;
    out.push(t);
  }
  return out;
}

describe('Feature: ui-ux-refresh, Property 13: Remaining seconds is a non-negative, non-increasing integer', () => {
  // **Validates: Requirements 11.2, 11.3**
  it('is a non-negative integer, ceil of the difference, 0 once elapsed reaches total, and never increases', () => {
    const rng = new Prng(0x5eed13);
    for (let i = 0; i < ITERATIONS; i++) {
      const total = genTotal(rng);
      let prev = Infinity;
      for (const elapsed of genElapsed(rng, total)) {
        const r = remainingSeconds(total, elapsed);
        const ctx = `total=${total} elapsed=${elapsed} r=${r}`;

        expect(Number.isInteger(r), ctx).toBe(true);
        expect(r, ctx).toBeGreaterThanOrEqual(0);
        if (elapsed >= total) {
          expect(r, ctx).toBe(0);
        } else {
          // Ceiling of the difference: the smallest integer not below total - elapsed.
          const diff = total - elapsed;
          expect(r, ctx).toBeGreaterThanOrEqual(diff);
          expect(r - 1, ctx).toBeLessThan(diff);
        }
        expect(r, ctx).toBeLessThanOrEqual(prev);
        prev = r;
      }
    }
  });

  it('matches worked examples', () => {
    expect(remainingSeconds(9, 0)).toBe(9);
    expect(remainingSeconds(9, 0.2)).toBe(9);
    expect(remainingSeconds(8.6, 0)).toBe(9);
    expect(remainingSeconds(9, 8.01)).toBe(1);
    expect(remainingSeconds(9, 9)).toBe(0);
    expect(remainingSeconds(9, 12.5)).toBe(0);
    expect(remainingSeconds(0, 0)).toBe(0);
  });
});

const TX_STATES: readonly TxState[] = ['compose', 'sending', 'sent', 'cancelled', 'audioBlocked', 'error'];
const OUTCOME_STATES: readonly TxState[] = ['cancelled', 'audioBlocked', 'error'];
const SPEED_IDS = Object.keys(SPEEDS) as SpeedId[];
const EVENT_KINDS: readonly TxEvent['t'][] = [
  'send',
  'retry',
  'resend',
  'ended',
  'cancelled',
  'audioBlocked',
  'error',
  'speedChange',
  'edit',
  'done',
];

/** Uniform element of a non-empty list, using one `rng.int` draw. */
function pick<T>(rng: Prng, list: readonly T[]): T {
  const v = list[rng.int(list.length)];
  if (v === undefined) throw new Error('pick from an empty list');
  return v;
}

function genSpeed(rng: Prng): SpeedId {
  return pick(rng, SPEED_IDS);
}

/** A plain Alert object; the reducer only stores it, so any valid-shaped value works. */
function genAlert(rng: Prng): Alert {
  return {
    alertType: pick(rng, ALERT_TYPE_LIST).code,
    headcount: rng.int(32),
    location: { kind: 'none' },
    messageId: rng.int(256),
    hopCount: 0,
  };
}

/** One event drawn uniformly from all ten kinds. */
function genEvent(rng: Prng): TxEvent {
  const t = pick(rng, EVENT_KINDS);
  switch (t) {
    case 'send':
      return { t, alert: genAlert(rng), speed: genSpeed(rng) };
    case 'retry':
    case 'speedChange':
      return { t, speed: genSpeed(rng) };
    default:
      return { t };
  }
}

describe('Feature: ui-ux-refresh, Property 14: Transmit reducer stays in defined states and locks controls correctly', () => {
  // **Validates: Requirements 11.1, 11.4, 11.5, 11.6, 11.7, 11.10, 11.12, 11.13**
  it('stays in the six states, locks exactly in sending and sent, and follows done, edit, and outcome rules', () => {
    const rng = new Prng(0x5eed14);
    // Coverage counters so the property cannot pass vacuously.
    const visited = new Set<TxState>();
    let doneFromSent = 0;
    let editWhileLocked = 0;

    for (let i = 0; i < ITERATIONS; i++) {
      const length = 1 + rng.int(50);
      let m: TxModel = INITIAL_TX;
      const trace: string[] = [];
      for (let step = 0; step < length; step++) {
        const e = genEvent(rng);
        const n = txReduce(m, e);
        trace.push(`${m.state} --${e.t}--> ${n.state}`);
        const ctx = `seq ${i} step ${step}: ${trace.join(', ')}`;

        expect(TX_STATES, ctx).toContain(n.state);
        expect(controlsLocked(n.state), ctx).toBe(n.state === 'sending' || n.state === 'sent');

        if (e.t === 'done' && m.state === 'sent') {
          doneFromSent++;
          expect(n.state, ctx).toBe('compose');
          expect(n.pending, ctx).toBeNull();
        }
        if (e.t === 'edit' && (m.state === 'sending' || m.state === 'sent')) {
          editWhileLocked++;
          expect(n, ctx).toBe(m);
        }
        if (OUTCOME_STATES.includes(n.state) && n.state !== m.state) {
          expect(m.state, ctx).toBe('sending');
        }

        visited.add(n.state);
        m = n;
      }
    }

    expect([...visited].sort()).toEqual([...TX_STATES].sort());
    expect(doneFromSent).toBeGreaterThan(0);
    expect(editWhileLocked).toBeGreaterThan(0);
  });

  it('locks controls exactly in sending and sent', () => {
    for (const s of TX_STATES) {
      expect(controlsLocked(s), s).toBe(s === 'sending' || s === 'sent');
    }
  });
});

/** User actions on the Send view. Outcomes only matter while sending; the reducer ignores them elsewhere. */
type UserAction = 'click' | 'ended' | 'cancelled' | 'audioBlocked' | 'error' | 'speedChange' | 'edit' | 'done';
const USER_ACTIONS: readonly UserAction[] = [
  'click',
  'click',
  'ended',
  'cancelled',
  'audioBlocked',
  'error',
  'speedChange',
  'edit',
  'done',
];

describe('Feature: ui-ux-refresh, Property 15: A new Message_ID is allocated once per distinct pending alert', () => {
  // **Validates: Requirements 1.3, 11.15, 11.20, 11.21, 11.22, 11.23**
  it('allocates exactly on Send clicks with no pending alert, once per distinct pending alert', () => {
    const rng = new Prng(0x5eed15);
    // Coverage counters so the property cannot pass vacuously.
    let resends = 0;
    let retries = 0;
    let speedChangesWithPending = 0;
    let sendsAfterDiscard = 0;

    for (let i = 0; i < ITERATIONS; i++) {
      // Counting fake standing in for radio.ids.next().
      let calls = 0;
      const allocate = (): number => calls++ % 256;
      const build = (id: number): Alert => ({ ...genAlert(rng), messageId: id });

      let m: TxModel = INITIAL_TX;
      let speed: SpeedId = 'slow';
      let newIdClicks = 0;
      let discarded = false;
      const alerts = new Set<Alert>();
      const trace: string[] = [];
      const length = 1 + rng.int(50);

      for (let step = 0; step < length; step++) {
        const action: UserAction = USER_ACTIONS[rng.int(USER_ACTIONS.length)] ?? 'click';
        const before = calls;
        let n: TxModel;

        if (action === 'click') {
          const hadPending = m.pending !== null;
          const e = sendClickEvent(m, speed, allocate, build);
          n = e === null ? m : txReduce(m, e);
          trace.push(`${m.state} --click(${e?.t ?? 'null'})--> ${n.state}`);
          const ctx = `seq ${i} step ${step}: ${trace.join(', ')}`;
          if (hadPending) {
            expect(calls - before, ctx).toBe(0);
            expect(e?.t ?? null, ctx).not.toBe('send');
            if (e?.t === 'resend') resends++;
            if (e?.t === 'retry') retries++;
          } else {
            newIdClicks++;
            expect(calls - before, ctx).toBe(1);
            expect(e?.t, ctx).toBe('send');
            expect(n.pending?.alert, ctx).toBe(e?.t === 'send' ? e.alert : undefined);
            expect(n.pending?.alert.messageId, ctx).toBe(before % 256);
            if (discarded) sendsAfterDiscard++;
            discarded = false;
          }
        } else {
          let e: TxEvent;
          if (action === 'speedChange') {
            speed = genSpeed(rng);
            e = { t: 'speedChange', speed };
            if (m.pending !== null) speedChangesWithPending++;
          } else {
            e = { t: action };
          }
          n = txReduce(m, e);
          trace.push(`${m.state} --${e.t}--> ${n.state}`);
          const ctx = `seq ${i} step ${step}: ${trace.join(', ')}`;
          expect(calls - before, ctx).toBe(0);
          if (m.pending !== null && n.pending === null) {
            expect(['edit', 'done'], ctx).toContain(action);
            discarded = true;
          }
        }

        if (n.pending !== null) alerts.add(n.pending.alert);
        const ctx = `seq ${i} step ${step}: ${trace.join(', ')}`;
        expect(calls, ctx).toBe(newIdClicks);
        expect(alerts.size, ctx).toBe(calls);
        m = n;
      }
    }

    expect(resends).toBeGreaterThan(0);
    expect(retries).toBeGreaterThan(0);
    expect(speedChangesWithPending).toBeGreaterThan(0);
    expect(sendsAfterDiscard).toBeGreaterThan(0);
  });
});

/** Actions after the first Send, with no edit or done. 'resendButton' is the Sent view's Resend button. */
type RetryAction = 'click' | 'resendButton' | 'speedChange' | 'ended' | 'cancelled' | 'audioBlocked' | 'error';
const RETRY_ACTIONS: readonly RetryAction[] = [
  'click',
  'click',
  'resendButton',
  'speedChange',
  'speedChange',
  'ended',
  'ended',
  'cancelled',
  'audioBlocked',
  'error',
];

describe('Feature: ui-ux-refresh, Property 16: Retries without edits transmit the identical Alert object and Message_ID', () => {
  // **Validates: Requirements 11.9, 11.18, 11.19**
  it('reuses the first Alert and Message_ID; retry uses the current speed, resend the stored speed', () => {
    const rng = new Prng(0x5eed16);
    // Coverage counters so the property cannot pass vacuously.
    let retries = 0;
    let retriesAtChangedSpeed = 0;
    let resends = 0;
    let resendsWithDifferentSelection = 0;
    let speedChangesWithPending = 0;

    for (let i = 0; i < ITERATIONS; i++) {
      // Counting fake standing in for radio.ids.next().
      let calls = 0;
      const allocate = (): number => calls++ % 256;
      const build = (id: number): Alert => ({ ...genAlert(rng), messageId: id });

      // First transmission: a Send click with no pending alert.
      let speed: SpeedId = genSpeed(rng);
      const first = sendClickEvent(INITIAL_TX, speed, allocate, build);
      expect(first?.t).toBe('send');
      let m = first === null ? INITIAL_TX : txReduce(INITIAL_TX, first);
      expect(m.state).toBe('sending');
      expect(calls).toBe(1);
      const firstAlert = m.pending?.alert;
      expect(firstAlert).toBeDefined();
      expect(firstAlert).toBe(first?.t === 'send' ? first.alert : undefined);
      const firstId = firstAlert?.messageId;
      expect(m.pending?.speed).toBe(speed);

      const trace: string[] = [`compose --click(send)--> sending`];
      const length = 1 + rng.int(40);

      for (let step = 0; step < length; step++) {
        const action = pick(rng, RETRY_ACTIONS);
        let e: TxEvent | null;
        if (action === 'click') {
          e = sendClickEvent(m, speed, allocate, build);
        } else if (action === 'resendButton') {
          e = { t: 'resend' };
        } else if (action === 'speedChange') {
          speed = genSpeed(rng);
          e = { t: 'speedChange', speed };
        } else {
          e = { t: action };
        }
        const n = e === null ? m : txReduce(m, e);
        trace.push(`${m.state} --${action}(${e?.t ?? 'null'})--> ${n.state}`);
        const ctx = `seq ${i} step ${step}: ${trace.join(', ')}`;

        // No later action allocates, and the pending alert is never dropped or replaced.
        expect(calls, ctx).toBe(1);
        expect(n.pending, ctx).not.toBeNull();
        expect(n.pending?.alert, ctx).toBe(firstAlert);
        expect(n.pending?.alert.messageId, ctx).toBe(firstId);

        if (e?.t === 'speedChange') {
          expect(n.pending, ctx).toBe(m.pending);
          expect(n.state, ctx).toBe(m.state);
          speedChangesWithPending++;
        }

        const transmitted = m.state !== 'sending' && n.state === 'sending';
        if (transmitted) {
          expect(['retry', 'resend'], ctx).toContain(e?.t);
          if (e?.t === 'retry') {
            retries++;
            if (speed !== m.pending?.speed) retriesAtChangedSpeed++;
            expect(n.pending?.speed, ctx).toBe(speed);
          } else if (e?.t === 'resend') {
            resends++;
            if (speed !== m.pending?.speed) resendsWithDifferentSelection++;
            expect(m.state, ctx).toBe('sent');
            expect(n.pending?.speed, ctx).toBe(m.pending?.speed);
          }
        }

        m = n;
      }
    }

    expect(retries).toBeGreaterThan(0);
    expect(retriesAtChangedSpeed).toBeGreaterThan(0);
    expect(resends).toBeGreaterThan(0);
    expect(resendsWithDifferentSelection).toBeGreaterThan(0);
    expect(speedChangesWithPending).toBeGreaterThan(0);
  });

  it('Send → Cancel → speed change → Send again allocates once and reuses the Alert at the new speed', () => {
    let calls = 0;
    const allocate = (): number => calls++;
    const build = (id: number): Alert => ({ ...genAlert(new Prng(0x5eed16f)), messageId: id });

    const send = sendClickEvent(INITIAL_TX, 'slow', allocate, build);
    expect(send?.t).toBe('send');
    let m = send === null ? INITIAL_TX : txReduce(INITIAL_TX, send);
    expect(m.state).toBe('sending');
    expect(m.pending?.speed).toBe('slow');
    const alert = m.pending?.alert;

    m = txReduce(m, { t: 'cancelled' });
    expect(m.state).toBe('cancelled');

    const pendingBefore = m.pending;
    m = txReduce(m, { t: 'speedChange', speed: 'slower' });
    expect(m.pending).toBe(pendingBefore);

    const again = sendClickEvent(m, 'slower', allocate, build);
    expect(again).toEqual({ t: 'retry', speed: 'slower' });
    m = again === null ? m : txReduce(m, again);

    expect(calls).toBe(1);
    expect(m.state).toBe('sending');
    expect(m.pending?.alert).toBe(alert);
    expect(m.pending?.alert.messageId).toBe(0);
    expect(m.pending?.speed).toBe('slower');
  });
});

/** Expected label prefix per state, written from Req 2.3, 11.16, 11.17, 11.24 rather than the implementation. */
const EXPECTED_PREFIX: Readonly<Record<TxState, string>> = {
  compose: 'Send alert',
  sending: 'Send alert',
  sent: 'Send alert',
  cancelled: 'Send again',
  audioBlocked: 'Try again',
  error: 'Try again',
};

/** Any of the six states, with or without a pending alert; the label must not depend on pending. */
function genTxModel(rng: Prng): TxModel {
  const state = pick(rng, TX_STATES);
  const pending = rng.int(2) === 0 ? null : { alert: genAlert(rng), speed: genSpeed(rng) };
  return { state, pending };
}

describe('Feature: ui-ux-refresh, Property 17: Send button label matches the transmit state and speed', () => {
  // **Validates: Requirements 2.3, 2.4, 11.16, 11.17, 11.24**
  it('is "Choose an alert type" without a type, otherwise the state prefix · speedEstimate(speed)', () => {
    const rng = new Prng(0x5eed17);
    // Coverage: every (state, speed, hasType) combination must be generated.
    const seen = new Set<string>();

    for (let i = 0; i < ITERATIONS; i++) {
      const m = genTxModel(rng);
      for (const speed of SPEED_IDS) {
        for (const hasType of [false, true]) {
          const label = sendButtonLabel(m, speed, hasType);
          const ctx = `iter ${i}: state=${m.state} pending=${m.pending === null ? 'null' : 'set'} speed=${speed} hasType=${hasType}`;
          if (hasType) {
            expect(label, ctx).toBe(`${EXPECTED_PREFIX[m.state]} · ${speedEstimate(speed)}`);
          } else {
            expect(label, ctx).toBe('Choose an alert type');
          }
          seen.add(`${m.state}|${speed}|${hasType}`);
        }
      }
    }

    expect(seen.size).toBe(TX_STATES.length * SPEED_IDS.length * 2);
  });

  it('matches the exact strings from the requirements', () => {
    const at = (state: TxState): TxModel => ({ state, pending: null });
    expect(sendButtonLabel(at('compose'), 'slow', true)).toBe('Send alert · ~9 s');
    expect(sendButtonLabel(at('compose'), 'slower', true)).toBe('Send alert · ~18 s');
    expect(sendButtonLabel(at('sending'), 'slow', true)).toBe('Send alert · ~9 s');
    expect(sendButtonLabel(at('sent'), 'slow', true)).toBe('Send alert · ~9 s');
    expect(sendButtonLabel(at('cancelled'), 'slow', true)).toBe('Send again · ~9 s');
    expect(sendButtonLabel(at('audioBlocked'), 'slow', true)).toBe('Try again · ~9 s');
    expect(sendButtonLabel(at('audioBlocked'), 'slower', true)).toBe('Try again · ~18 s');
    expect(sendButtonLabel(at('error'), 'slower', true)).toBe('Try again · ~18 s');
    expect(sendButtonLabel(INITIAL_TX, 'slow', false)).toBe('Choose an alert type');
  });
});
