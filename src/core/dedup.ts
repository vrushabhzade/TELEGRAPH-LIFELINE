/**
 * Received-alert log with deduplication.
 *
 * Dedup key = message ID + alert type + headcount + location code. Hop count is
 * excluded so relayed copies match the original. A key is remembered for
 * DEDUP_WINDOW_SEC from when it was first heard. The log keeps the newest 50
 * entries on the device.
 */
import type { Alert } from './frame.ts';
import { DEDUP_WINDOW_SEC, type HeaderFields, type SpeedId } from './generated/protocol.ts';
import { decodeLocation } from './location.ts';
import { readJson, type KeyValueStore } from './storage.ts';

export const LOG_KEY = 'tl.alerts.v1';
export const MAX_LOG_ENTRIES = 50;

export interface AlertEntry {
  key: string;
  alert: Alert;
  header: HeaderFields;
  /** ms since epoch */
  firstHeard: number;
  lastHeard: number;
  copiesHeard: number;
  minHop: number;
  speed: SpeedId;
  toneSnrDb: number | null;
  /** True if this device originated the alert. */
  own?: boolean;
}

export interface AcceptMeta {
  speed: SpeedId;
  toneSnrDb: number | null;
  own?: boolean;
}

export type AcceptResult = { kind: 'new' | 'duplicate'; entry: AlertEntry };

export function dedupKey(h: Pick<HeaderFields, 'messageId' | 'alertType' | 'headcount' | 'location'>): string {
  return `${h.messageId}:${h.alertType}:${h.headcount}:${h.location}`;
}

function isEntry(e: unknown): e is AlertEntry {
  if (typeof e !== 'object' || e === null) return false;
  const x = e as Partial<AlertEntry>;
  return (
    typeof x.key === 'string' &&
    typeof x.firstHeard === 'number' &&
    typeof x.lastHeard === 'number' &&
    typeof x.copiesHeard === 'number' &&
    typeof x.minHop === 'number' &&
    typeof x.header === 'object' &&
    x.header !== null &&
    typeof x.alert === 'object' &&
    x.alert !== null &&
    dedupKey(x.header) === x.key &&
    decodeLocation(x.header.location) !== null
  );
}

export class AlertLog {
  private log: AlertEntry[] = [];
  private readonly seen = new Map<string, AlertEntry>();
  private readonly windowMs: number;
  private readonly maxEntries: number;
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly store: KeyValueStore,
    private readonly now: () => number = Date.now,
    opts: { windowMs?: number; maxEntries?: number } = {},
  ) {
    this.windowMs = opts.windowMs ?? DEDUP_WINDOW_SEC * 1000;
    this.maxEntries = opts.maxEntries ?? MAX_LOG_ENTRIES;
    const saved = readJson<unknown[]>(store, LOG_KEY);
    if (Array.isArray(saved)) this.log = saved.filter(isEntry).slice(0, this.maxEntries);
    const cutoff = this.now() - this.windowMs;
    for (const e of this.log) if (e.firstHeard >= cutoff && !this.seen.has(e.key)) this.seen.set(e.key, e);
  }

  get persistent(): boolean {
    return this.store.persistent;
  }

  /** Newest first. */
  entries(): readonly AlertEntry[] {
    return this.log;
  }

  onChange(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** Record a valid alert. Returns whether it is new or a duplicate of a recent one. */
  accept(alert: Alert, header: HeaderFields, meta: AcceptMeta): AcceptResult {
    const t = this.now();
    this.prune(t);
    const key = dedupKey(header);
    const existing = this.seen.get(key);
    if (existing) {
      existing.copiesHeard++;
      existing.lastHeard = t;
      existing.minHop = Math.min(existing.minHop, header.hopCount);
      this.changed();
      return { kind: 'duplicate', entry: existing };
    }
    const entry: AlertEntry = {
      key,
      alert,
      header,
      firstHeard: t,
      lastHeard: t,
      copiesHeard: 1,
      minHop: header.hopCount,
      speed: meta.speed,
      toneSnrDb: meta.toneSnrDb,
      ...(meta.own ? { own: true } : {}),
    };
    this.seen.set(key, entry);
    this.log.unshift(entry);
    if (this.log.length > this.maxEntries) this.log.length = this.maxEntries;
    this.changed();
    return { kind: 'new', entry };
  }

  /** True if the key was first heard within the dedup window. */
  has(key: string): boolean {
    this.prune(this.now());
    return this.seen.has(key);
  }

  clear(): void {
    this.log = [];
    this.seen.clear();
    this.changed();
  }

  private prune(t: number): void {
    const cutoff = t - this.windowMs;
    for (const [k, e] of this.seen) if (e.firstHeard < cutoff) this.seen.delete(k);
  }

  private changed(): void {
    this.store.set(LOG_KEY, JSON.stringify(this.log));
    for (const fn of this.listeners) fn();
  }
}
