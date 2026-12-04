/**
 * Message ID allocation: random (crypto.getRandomValues), never one of the
 * last 16 IDs this device sent. Also remembers the dedup keys of alerts this
 * device sent, so it can recognize its own alerts when they come back.
 */
import { DEDUP_WINDOW_SEC, MESSAGE_ID_BITS } from './generated/protocol.ts';
import { readJson, type KeyValueStore } from './storage.ts';

export const RECENT_ID_COUNT = 16;
export const SENT_KEY = 'tl.sent.v1';
const ID_SPACE = 2 ** MESSAGE_ID_BITS;
const MAX_RANDOM_TRIES = 64;

interface SentState {
  ids: number[];
  keys: { key: string; at: number }[];
}

export function cryptoRandomByte(): number {
  return crypto.getRandomValues(new Uint8Array(1))[0] as number;
}

export class MessageIdAllocator {
  private state: SentState;

  constructor(
    private readonly store: KeyValueStore,
    private readonly random: () => number = cryptoRandomByte,
    private readonly now: () => number = Date.now,
  ) {
    const saved = readJson<SentState>(store, SENT_KEY);
    this.state = {
      ids: Array.isArray(saved?.ids) ? saved.ids.filter((n) => Number.isInteger(n) && n >= 0 && n < ID_SPACE).slice(-RECENT_ID_COUNT) : [],
      keys: Array.isArray(saved?.keys) ? saved.keys.filter((k) => typeof k?.key === 'string' && typeof k?.at === 'number') : [],
    };
  }

  /** Recently used IDs, oldest first. */
  get recentIds(): readonly number[] {
    return this.state.ids;
  }

  /** Allocate and record a new message ID. */
  next(): number {
    const recent = new Set(this.state.ids);
    let id = -1;
    for (let i = 0; i < MAX_RANDOM_TRIES && id < 0; i++) {
      const r = Math.floor(this.random()) % ID_SPACE;
      if (!recent.has(r)) id = r;
    }
    if (id < 0) {
      // Random source keeps colliding (should not happen with crypto); walk to a free ID.
      const start = Math.floor(this.random()) % ID_SPACE;
      for (let k = 0; k < ID_SPACE && id < 0; k++) {
        const r = (start + k) % ID_SPACE;
        if (!recent.has(r)) id = r;
      }
    }
    this.state.ids = [...this.state.ids, id].slice(-RECENT_ID_COUNT);
    this.save();
    return id;
  }

  /** Remember a dedup key this device transmitted. */
  recordSentKey(key: string): void {
    this.prune();
    this.state.keys.push({ key, at: this.now() });
    this.save();
  }

  /** True if this device sent an alert with this dedup key within the dedup window. */
  isOwnKey(key: string): boolean {
    this.prune();
    return this.state.keys.some((k) => k.key === key);
  }

  private prune(): void {
    const cutoff = this.now() - DEDUP_WINDOW_SEC * 1000;
    this.state.keys = this.state.keys.filter((k) => k.at >= cutoff);
  }

  private save(): void {
    this.store.set(SENT_KEY, JSON.stringify(this.state));
  }
}
