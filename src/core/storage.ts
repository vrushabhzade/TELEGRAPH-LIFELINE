/** Small key-value storage abstraction: localStorage when it works, memory otherwise. */

export interface KeyValueStore {
  get(key: string): string | null;
  set(key: string, value: string): void;
  remove(key: string): void;
  /** False when data will not survive a reload. */
  readonly persistent: boolean;
}

export class MemoryStore implements KeyValueStore {
  readonly persistent = false;
  private readonly map = new Map<string, string>();
  get(key: string): string | null {
    return this.map.get(key) ?? null;
  }
  set(key: string, value: string): void {
    this.map.set(key, value);
  }
  remove(key: string): void {
    this.map.delete(key);
  }
}

class WebStore implements KeyValueStore {
  persistent = true;
  private readonly fallback = new MemoryStore();
  constructor(private readonly storage: Storage) {}
  get(key: string): string | null {
    try {
      return this.storage.getItem(key) ?? this.fallback.get(key);
    } catch {
      return this.fallback.get(key);
    }
  }
  set(key: string, value: string): void {
    this.fallback.set(key, value);
    try {
      this.storage.setItem(key, value);
    } catch {
      // Quota exceeded or storage disabled: keep working in memory.
      this.persistent = false;
    }
  }
  remove(key: string): void {
    this.fallback.remove(key);
    try {
      this.storage.removeItem(key);
    } catch {
      // ignore
    }
  }
}

/** Use the given Storage if it accepts a test write, else memory. */
export function createStore(storage: Storage | undefined): KeyValueStore {
  if (!storage) return new MemoryStore();
  try {
    const probe = '__tl_probe__';
    storage.setItem(probe, '1');
    storage.removeItem(probe);
    return new WebStore(storage);
  } catch {
    return new MemoryStore();
  }
}

export function readJson<T>(store: KeyValueStore, key: string): T | null {
  const raw = store.get(key);
  if (raw === null) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}
